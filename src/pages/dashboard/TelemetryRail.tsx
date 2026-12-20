import type { DashboardData } from "./useDashboardData";

function ArrowUpRightIcon() {
    return (
        <svg
            className="inline-block h-3.5 w-3.5 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M7 17 17 7" />
            <path d="M8 7h9v9" />
        </svg>
    );
}

const QUICK_JUMPS = [
    ["Build Planner", "build_planner"],
    ["Farming", "requirements"],
    ["Inventory", "inventory"],
    ["Mastery", "mastery"],
] as const;

export default function TelemetryRail({ data }: { data: DashboardData }) {
    const baroShort = data.baroStatus.present
        ? `Here now${data.baroStatus.location ? ` · ${data.baroStatus.location}` : ""}`
        : data.baroStatus.timeUntilMs > 0
          ? `In ${Math.floor(data.baroStatus.timeUntilMs / 86_400_000)}d ${Math.floor((data.baroStatus.timeUntilMs % 86_400_000) / 3_600_000)}h`
          : "Scheduled";

    return (
        <aside
            aria-label="Live telemetry"
            className="flex flex-col gap-5 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4 shadow-[var(--wf-shadow-panel)] xl:sticky xl:top-20"
        >
            <div className="flex items-center justify-between gap-2">
                <div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">
                        Live telemetry
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[color:var(--wf-success)] opacity-60" />
                            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[color:var(--wf-success)]" />
                        </span>
                        {data.worldData ? "Orbiter Link Active" : data.worldLoading ? "Linking…" : "Local Clock"}
                    </div>
                </div>
                <button
                    type="button"
                    onClick={data.refreshWorldState}
                    disabled={data.worldLoading || data.worldRefreshing}
                    className="rounded-lg border border-[color:var(--wf-border-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:opacity-50"
                >
                    {data.worldRefreshing ? "Syncing…" : "Sync"}
                </button>
            </div>

            <div className="grid grid-cols-2 gap-2 border-y border-[color:var(--wf-border-subtle)] py-3.5">
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-2">
                    <div className="text-[10px] text-[color:var(--wf-text-dim)]">Daily Reset</div>
                    <div className="mt-1 font-mono text-xs font-bold tabular-nums text-[color:var(--wf-text-strong)]">
                        {data.resets.dailyCountdown}
                    </div>
                </div>
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-2">
                    <div className="text-[10px] text-[color:var(--wf-text-dim)]">Weekly Reset</div>
                    <div className="mt-1 font-mono text-xs font-bold tabular-nums text-[color:var(--wf-text-strong)]">
                        {data.resets.weeklyCountdown}
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => data.navigateTo("world_state")}
                    className="col-span-2 flex items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2 text-left transition-opacity hover:opacity-90"
                >
                    <span className="flex items-center gap-2 text-xs font-semibold text-[color:var(--wf-accent-text)]">
                        <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--wf-accent-gold)]"
                            aria-hidden="true"
                        />
                        Baro Ki&apos;Teer
                    </span>
                    <span className="truncate font-mono text-[11px] font-semibold tabular-nums text-[color:var(--wf-accent-text)]">
                        {baroShort}
                    </span>
                </button>
            </div>

            <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">
                        Top live signals
                    </div>
                    <button
                        type="button"
                        onClick={() => data.navigateTo("world_state")}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:underline"
                    >
                        <span>Open World State</span>
                        <ArrowUpRightIcon />
                    </button>
                </div>

                {data.opportunities.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                        {data.opportunities.slice(0, 3).map((opp) => (
                            <button
                                key={opp.id}
                                type="button"
                                disabled={opp.accessState === "locked"}
                                onClick={() => data.navigateTo(opp.targetPage)}
                                title={opp.lockReason ?? opp.subtitle}
                                className="group flex w-full items-center gap-2.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-2 text-left transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] disabled:opacity-55"
                            >
                                <span
                                    className="h-2 w-2 shrink-0 rounded-full bg-[color:var(--wf-accent-teal)]"
                                    aria-hidden="true"
                                />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                        {opp.title}
                                    </span>
                                    <span className="block truncate text-[10px] text-[color:var(--wf-text-muted)]">
                                        {opp.matchReasons[0] ?? opp.subtitle}
                                    </span>
                                </span>
                                <span className="shrink-0 text-[10px] font-semibold uppercase text-[color:var(--wf-accent-text)]">
                                    {opp.accessState === "locked" ? "Locked" : <ArrowUpRightIcon />}
                                </span>
                            </button>
                        ))}
                    </div>
                ) : (
                    <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-3 text-xs text-[color:var(--wf-text-muted)]">
                        {data.worldLoading ? "Scanning Origin System…" : "No priority matches active right now."}
                    </div>
                )}
            </div>

            <div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">
                    Quick jump
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {QUICK_JUMPS.map(([label, page]) => (
                        <button
                            key={page}
                            type="button"
                            onClick={() => data.navigateTo(page)}
                            className="flex items-center justify-between gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-2 text-left text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                        >
                            <span className="truncate">{label}</span>
                            <span className="text-[color:var(--wf-text-dim)]" aria-hidden="true">
                                <ArrowUpRightIcon />
                            </span>
                        </button>
                    ))}
                </div>
            </div>
        </aside>
    );
}
