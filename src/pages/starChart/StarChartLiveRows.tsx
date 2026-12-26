import { useTrackerStore } from "../../store/store";
import { STAR_CHART_LIVE_ACTIVITY_LABELS, type StarChartLiveActivity } from "../../domain/logic/starChartWorldStateOverlay";

const timerFormat = new Intl.DateTimeFormat("en", { timeZone: "UTC", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" });

export function StarChartLiveRows({ rows, onInspectNode }: {
    rows: readonly StarChartLiveActivity[];
    onInspectNode?: (id: string) => void;
}) {
    const done = useTrackerStore((store) => store.state.worldState);
    if (!rows.length) return <p className="text-sm text-[color:var(--wf-text-muted)]">No current occurrences match these filters.</p>;
    return (
        <ul className="space-y-2" aria-label="Current activities">
            {rows.map((row) => {
                const key = row.completionKey;
                const completed = key && (row.completionScope === "invasion" ? done?.doneInvasions
                    : row.completionScope === "event" ? done?.doneEventInstances : done?.doneWorldStateActivityInstances)?.includes(key);
                return (
                    <li key={row.id} className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                            <p className="break-words text-sm font-semibold text-[color:var(--wf-text-strong)]">{row.label}</p>
                            {row.expiry && Number.isFinite(Date.parse(row.expiry)) && <time className="text-xs tabular-nums text-[color:var(--wf-text-muted)]" dateTime={row.expiry}>Ends {timerFormat.format(new Date(row.expiry))}</time>}
                        </div>
                        <p className="break-words text-xs text-[color:var(--wf-text-muted)]">
                            {[STAR_CHART_LIVE_ACTIVITY_LABELS[row.kind], row.location, row.steelPath === undefined ? undefined : row.steelPath ? "Steel Path" : "Normal", row.details].filter(Boolean).join(" · ")}
                        </p>
                        {(key || (row.nodeId && onInspectNode)) && <div className="flex flex-wrap gap-2">
                            {row.nodeId && onInspectNode && <button type="button" className="min-h-11 rounded px-1 text-xs font-medium underline" onClick={() => onInspectNode(row.nodeId!)}>Inspect location<span className="sr-only"> for {row.label}</span></button>}
                            {key && <button type="button" aria-pressed={Boolean(completed)} className="min-h-11 rounded px-1 text-xs font-medium underline" onClick={() => {
                                const store = useTrackerStore.getState();
                                if (row.completionScope === "invasion") store.toggleInvasionDone(key);
                                else if (row.completionScope === "event") store.toggleEventInstanceDone(key);
                                else store.setWorldStateActivityInstanceDone(key, !completed);
                            }}>{completed ? "Undo completion" : "Mark activity done"}<span className="sr-only">: {row.label}</span></button>}
                        </div>}
                    </li>
                );
            })}
        </ul>
    );
}
