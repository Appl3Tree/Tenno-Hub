import { useTrackerStore } from "../../store/store";
import { STAR_CHART_LIVE_ACTIVITY_LABELS, type StarChartLiveActivity } from "../../domain/logic/starChartWorldStateOverlay";

const timerFormat = new Intl.DateTimeFormat("en", { timeZone: "UTC", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" });

export function StarChartLiveRows({ rows, onInspectNode, compactGrid = false }: {
    rows: readonly StarChartLiveActivity[];
    onInspectNode?: (id: string) => void;
    compactGrid?: boolean;
}) {
    const done = useTrackerStore((store) => store.state.worldState);
    if (!rows.length) return <p className="text-sm text-[color:var(--wf-text-muted)]">No current occurrences match these filters.</p>;
    return (
        <ul className={compactGrid ? "grid gap-2 sm:grid-cols-2" : "space-y-2"} aria-label="Current activities">
            {rows.map((row) => {
                const key = row.completionKey;
                const completed = key && (row.completionScope === "invasion" ? done?.doneInvasions
                    : row.completionScope === "event" ? done?.doneEventInstances : done?.doneWorldStateActivityInstances)?.includes(key);
                return (
                    <li
                        key={row.id}
                        className={`flex min-w-0 flex-col justify-between gap-2 rounded-lg border p-2.5 ${
                            completed
                                ? "border-[color:var(--wf-success)]/35 bg-[color:var(--wf-success-soft)] opacity-85"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]"
                        }`}
                    >
                        <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                                <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-muted)]">
                                    {STAR_CHART_LIVE_ACTIVITY_LABELS[row.kind]}
                                </span>
                                {row.expiry && Number.isFinite(Date.parse(row.expiry)) && (
                                    <time className="text-[11px] tabular-nums text-[color:var(--wf-text-muted)]" dateTime={row.expiry}>
                                        Ends {timerFormat.format(new Date(row.expiry))}
                                    </time>
                                )}
                            </div>
                            <p className="wrap-anywhere text-sm font-semibold text-[color:var(--wf-text-strong)]">{row.label}</p>
                            <p className="wrap-anywhere text-xs text-[color:var(--wf-text-muted)]">
                                {[row.location, row.steelPath === undefined ? undefined : row.steelPath ? "Steel Path" : "Normal", row.details].filter(Boolean).join(" · ")}
                            </p>
                        </div>
                        {(key || (row.nodeId && onInspectNode)) && (
                            <div className="flex flex-wrap gap-1.5">
                                {row.nodeId && onInspectNode && (
                                    <button
                                        type="button"
                                        className="inline-flex min-h-9 items-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-hover)]"
                                        onClick={() => onInspectNode(row.nodeId!)}
                                    >
                                        Inspect node<span className="sr-only"> for {row.label}</span>
                                    </button>
                                )}
                                {key && (
                                    <button
                                        type="button"
                                        aria-pressed={Boolean(completed)}
                                        className={`inline-flex min-h-9 items-center rounded-md border px-2.5 text-xs font-medium ${
                                            completed
                                                ? "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-accent-border)]"
                                        }`}
                                        onClick={() => {
                                            const store = useTrackerStore.getState();
                                            if (row.completionScope === "invasion") store.toggleInvasionDone(key);
                                            else if (row.completionScope === "event") store.toggleEventInstanceDone(key);
                                            else store.setWorldStateActivityInstanceDone(key, !completed);
                                        }}
                                    >
                                        {completed ? "✓ Done (Undo)" : "Mark done"}<span className="sr-only">: {row.label}</span>
                                    </button>
                                )}
                            </div>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}
