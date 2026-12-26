import { useMemo, type ReactNode } from "react";
import { WorkspaceSection } from "../../components/workspace/WorkspaceChrome";

interface StarChartModeEntry {
    id: string;
    title: string;
    category: string;
    summary?: string;
}

export function StarChartModesView({ activities, onInspectActivity, children }: {
    /** Entries already filtered by the Star Chart search and visibility rules. */
    activities: readonly StarChartModeEntry[];
    onInspectActivity(id: string): void;
    children?: ReactNode;
}) {
    const byCategory = useMemo(() => {
        const groups = new Map<string, StarChartModeEntry[]>();
        for (const entry of activities) {
            const group = groups.get(entry.category);
            if (group) group.push(entry);
            else groups.set(entry.category, [entry]);
        }
        return [...groups];
    }, [activities]);

    return (
        <WorkspaceSection title="Modes" subtitle="Browse repeatable activities and game modes. Select one to read its details.">
            {children && <div className="mb-4 min-w-0">{children}</div>}
            {byCategory.length ? (
                <div className="space-y-4">
                    {byCategory.map(([category, entries]) => (
                        <section key={category} aria-label={category} className="min-w-0">
                            <h3 className="mb-2 wrap-anywhere text-sm font-semibold text-[color:var(--wf-text-strong)]">{category}</h3>
                            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                                {entries.map((entry) => (
                                    <li key={entry.id} className="min-w-0">
                                        <button type="button" onClick={() => onInspectActivity(entry.id)}
                                            className="flex h-full min-h-11 w-full flex-col justify-center gap-1 rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5 text-left hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]">
                                            <span className="wrap-anywhere text-sm font-semibold text-[color:var(--wf-text-strong)]">{entry.title}</span>
                                            {entry.summary && <span className="wrap-anywhere text-xs leading-relaxed text-[color:var(--wf-text-muted)]">{entry.summary}</span>}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
            ) : <p className="text-sm text-[color:var(--wf-text-muted)]">No catalog modes match the current filters.</p>}
        </WorkspaceSection>
    );
}
