import { useTrackerStore } from "../../store/store";
import { getDailyAllowanceProgress } from "../../domain/account/dailyAllowances";
import { PR } from "../../domain/ids/prereqIds";

export default function DailyAllowanceSummary() {
    const snapshot = useTrackerStore(s => s.state.accountObservations);
    const rank = useTrackerStore(s => s.state.player.masteryRank);
    const tau = useTrackerStore(s => s.state.prereqs.completed[PR.TAU_QUEST] === true);
    const rows = getDailyAllowanceProgress(snapshot, rank).filter(row =>
        tau || !["DailyAffiliationGlaive", "DailyAffiliationTaufornax"].includes(row.key));
    if (!rows.length) return null;
    return <details className="mb-4 rounded-xl border border-slate-600 p-3">
        <summary className="cursor-pointer font-semibold">Imported daily allowance estimates</summary>
        <p className="my-2 text-xs opacity-75">Imported {snapshot ? new Date(snapshot.importedAt).toLocaleString() : "unknown"}. Capture time is unverified. Estimates use reported values as remaining allowance.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{rows.map(row =>
            <div key={row.key} className="rounded border border-slate-700 p-2 text-xs">
                <div className="font-medium">{row.label}</div>
                {row.cap !== null && row.earned !== null ? <>
                    <div>{row.earned.toLocaleString()} / {row.cap.toLocaleString()} estimated earned</div>
                    <progress className="w-full" value={row.earned} max={row.cap} />
                    <div>{row.remaining.toLocaleString()} reported remaining</div>
                </> : <div>Reported value {row.remaining.toLocaleString()} · cap unverified</div>}
                <div>{row.stale ? "Previous reset period" : "Estimated reset"} · {new Date(row.resetsAt).toLocaleString()}</div>
                <div className="opacity-75">Imported {new Date(row.importedAt).toLocaleString()} · {snapshot?.provenance?.[`dailyAllowances.${row.key}`]?.source ?? "source unknown"}</div>
            </div>)}</div>
    </details>;
}
