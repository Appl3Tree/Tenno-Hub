export interface CompletedDrawerRow {
    key: string;
    label: string;
    meta?: string;
    undoAriaLabel: string;
    onUndo: () => void;
}

export function CompletedActivityDrawer({
    rows,
    expanded,
    onToggle,
}: {
    rows: readonly CompletedDrawerRow[];
    expanded: boolean;
    onToggle: () => void;
}) {
    if (rows.length === 0) return null;

    return (
        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/70">
            <button
                type="button"
                aria-expanded={expanded}
                onClick={onToggle}
                className="flex min-h-[34px] w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-text-strong)]"
            >
                <span className="inline-flex items-center gap-1.5">
                    <span className="text-[10px] text-[color:var(--wf-success)]" aria-hidden="true">✓</span>
                    <span>Completed ({rows.length})</span>
                </span>
                <span className="text-[10px] text-[color:var(--wf-text-dim)]" aria-hidden="true">
                    {expanded ? "▾" : "▸"}
                </span>
            </button>
            {expanded && (
                <div className="divide-y divide-[color:var(--wf-border-subtle)]/60 border-t border-[color:var(--wf-border-subtle)]/70 px-2.5 py-1">
                    {rows.map((row) => (
                        <div
                            key={row.key}
                            className="flex items-center justify-between gap-2 py-1.5 text-[11px]"
                        >
                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                <span className="shrink-0 text-[color:var(--wf-success)]" aria-hidden="true">✓</span>
                                <span className="truncate text-[color:var(--wf-text-dim)] line-through">
                                    {row.label}
                                </span>
                                {row.meta && (
                                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-[color:var(--wf-text-disabled)]">
                                        {row.meta}
                                    </span>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={row.onUndo}
                                aria-label={row.undoAriaLabel}
                                className="shrink-0 rounded border border-transparent px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-dim)] transition-colors hover:border-[color:var(--wf-border-subtle)] hover:bg-[color:var(--wf-surface-1)] hover:text-[color:var(--wf-text-strong)]"
                            >
                                Undo
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
