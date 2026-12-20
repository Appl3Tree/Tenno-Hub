import ModBuilder from "./tools/ModBuilder";

export default function BuildPlanner() {
    return (
        <div className="mx-auto w-full max-w-[1760px] min-w-0 space-y-3 px-0 sm:px-1 md:px-2">
            <header className="flex min-h-12 flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-4 py-3 shadow-[var(--wf-shadow-panel)]">
                <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--wf-accent-text)]">Orbital Command · Arsenal</div>
                    <h1 className="mt-1 truncate text-xl font-semibold text-[color:var(--wf-text-strong)]">Build Planner</h1>
                </div>
                <p className="hidden max-w-xl text-right text-xs text-[color:var(--wf-text-muted)] sm:block">Tune weapon configuration, encounter assumptions, and mod choices in one responsive studio.</p>
            </header>
            <ModBuilder />
        </div>
    );
}
