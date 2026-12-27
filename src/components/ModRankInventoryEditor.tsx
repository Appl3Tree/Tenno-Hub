import { useMemo, useState } from "react";

export default function ModRankInventoryEditor({
    maxRank,
    rankCounts,
    unknownCount,
    totalCount,
    onChange,
    className = "",
    defaultExpanded = false,
    popover = false,
    buttonLabel = "Ranks",
    ariaLabel = "Show owned copies by rank",
}: {
    maxRank: number;
    rankCounts: Record<string, number>;
    unknownCount: number;
    totalCount: number;
    onChange: (rankCounts: Record<string, number>, unknownCount: number) => void;
    className?: string;
    defaultExpanded?: boolean;
    /** Render the expanded editor over the list instead of increasing row height. */
    popover?: boolean;
    buttonLabel?: string;
    ariaLabel?: string;
}) {
    const [expanded, setExpanded] = useState(defaultExpanded);
    const ranks = useMemo(() => Array.from({ length: Math.max(0, Math.floor(maxRank)) + 1 }, (_, rank) => rank), [maxRank]);
    const summary = useMemo(() => {
        const parts = Object.keys(rankCounts)
            .map(Number)
            .sort((left, right) => left - right)
            .filter((rank) => (rankCounts[String(rank)] ?? 0) > 0)
            .map((rank) => `R${rank} ×${rankCounts[String(rank)]}`);
        if (unknownCount > 0) parts.push(`Unknown rank ×${unknownCount}`);
        return parts.length > 0 ? parts.join(" · ") : "No copies";
    }, [rankCounts, unknownCount]);

    const changeRank = (rank: number, delta: number, assignUnknown = false) => {
        const key = String(rank);
        const next = { ...rankCounts };
        if (assignUnknown) {
            if (unknownCount <= 0) return;
            next[key] = (next[key] ?? 0) + 1;
            onChange(next, unknownCount - 1);
            return;
        }
        next[key] = Math.max(0, (next[key] ?? 0) + delta);
        if (next[key] <= 0) delete next[key];
        onChange(next, unknownCount);
    };

    return (
        <div className={["relative", className].filter(Boolean).join(" ")} onClick={(event) => event.stopPropagation()}>
            <button
                type="button"
                className="rounded-md border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2 py-1 text-[10px] font-medium text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-text-strong)]"
                aria-expanded={expanded}
                aria-label={ariaLabel}
                title={ariaLabel}
                onClick={() => setExpanded((value) => !value)}
            >
                {buttonLabel} · {totalCount}
            </button>
            {expanded && (
                <div className={[
                    "rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] p-3 shadow-xl",
                    popover
                        ? "absolute right-0 top-full z-50 mt-1 max-h-[min(70vh,32rem)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto"
                        : "mt-2",
                ].join(" ")}>
                    <div className="mb-2 flex items-center justify-between gap-3">
                        <div>
                            <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">Owned copies by rank (R0 = Unranked)</div>
                            <div className="mt-0.5 max-w-64 text-[10px] leading-4 text-[color:var(--wf-text-dim)]">{summary}</div>
                        </div>
                        <button type="button" className="inline-flex h-6 w-6 items-center justify-center rounded text-xs text-[color:var(--wf-text-dim)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]" onClick={() => setExpanded(false)} aria-label="Close rank editor">✕</button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {ranks.map((rank) => {
                            const count = rankCounts[String(rank)] ?? 0;
                            return (
                                <div key={rank} className="flex items-center justify-between gap-1 rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-1.5 py-1">
                                    <span className="w-7 text-[10px] font-mono text-[color:var(--wf-text-muted)]" title={rank === 0 ? "Unranked (Rank 0)" : `Rank ${rank}`}>R{rank}</span>
                                    <button type="button" className="h-6 w-6 rounded bg-[color:var(--wf-surface-2)] text-[color:var(--wf-text)] disabled:opacity-30" disabled={count <= 0} onClick={() => changeRank(rank, -1)} aria-label={rank === 0 ? "Remove one unranked (R0) copy" : `Remove one rank ${rank} copy`}>−</button>
                                    <span className="min-w-4 text-center text-[10px] font-mono text-[color:var(--wf-text-strong)]">{count}</span>
                                    <button type="button" className="h-6 w-6 rounded bg-[color:var(--wf-surface-2)] text-[color:var(--wf-text)]" onClick={() => changeRank(rank, 1)} aria-label={rank === 0 ? "Add one unranked (R0) copy" : `Add one rank ${rank} copy`}>+</button>
                                    {unknownCount > 0 ? (
                                        <button type="button" className="inline-flex h-6 w-6 items-center justify-center rounded text-[10px] text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-accent-soft)]" onClick={() => changeRank(rank, 0, true)} aria-label={`Assign one unknown-rank copy to ${rank === 0 ? "unranked (R0)" : `rank ${rank}`}`} title="Assign one unknown-rank copy here">↥</button>
                                    ) : <span className="w-6" />}
                                </div>
                            );
                        })}
                    </div>
                    {unknownCount > 0 && <div className="mt-2 text-[10px] text-[color:var(--wf-warning)]">{unknownCount} owned {unknownCount === 1 ? "copy has an" : "copies have an"} unknown rank (unrecorded, distinct from Unranked R0). Use ↥ to assign a copy to a rank.</div>}
                    <div className="mt-2 text-right text-[10px] text-[color:var(--wf-text-dim)]">Total owned: {totalCount}</div>
                </div>
            )}
        </div>
    );
}
