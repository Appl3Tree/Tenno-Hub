import { WorkspacePanel } from "../../components/workspace/WorkspaceChrome";
import { getWorldStateFeedStatus, isWorldStateEntryActive } from "../../lib/worldStateCache";
import { InfoHint } from "../../ui/components/InfoHint";
import type { DashboardData } from "./useDashboardData";

function fmtCompactMs(ms: number): string {
    if (ms <= 0) return "Soon";
    const totalSeconds = Math.floor(ms / 1000);
    const days = Math.floor(totalSeconds / 86_400);
    const hours = Math.floor((totalSeconds % 86_400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes >= 10) return `${minutes}m`;
    if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
    return `${seconds}s`;
}

function fmtCycleCountdown(expiry: string | undefined, now: number, fallback?: string): string {
    if (expiry) {
        const ms = Date.parse(expiry) - now;
        if (Number.isFinite(ms) && ms > 0) return fmtCompactMs(ms);
    }
    return fallback && fallback.trim() ? fallback : "Rotating";
}

function titleWord(value: string): string {
    const clean = value.trim();
    if (!clean) return "";
    return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
}

function getDuviriDotClass(state: string): string {
    switch (state.trim().toLowerCase()) {
        case "joy":
            return "bg-[color:var(--wf-warning)]";
        case "anger":
            return "bg-[color:var(--wf-danger)]";
        case "envy":
            return "bg-[color:var(--wf-success)]";
        case "fear":
            return "bg-[color:var(--wf-accent-primary)]";
        default:
            return "bg-[color:var(--wf-text-muted)]";
    }
}

function formatBoosterLabel(upgrade: {
    desc: string;
    operationSymbol: string;
    upgradeOperationValue: number;
    upgrade: string;
}): string {
    if (upgrade.desc.trim()) return upgrade.desc.trim();
    const parts = [
        upgrade.operationSymbol,
        upgrade.upgradeOperationValue ? String(upgrade.upgradeOperationValue) : "",
        upgrade.upgrade,
    ].filter(Boolean);
    return parts.join(" ") || "Global Booster";
}

function RefreshIcon({ spinning }: { spinning: boolean }) {
    return (
        <svg
            className={`h-3.5 w-3.5 shrink-0 ${spinning ? "animate-spin" : ""}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <path d="M21 3v6h-6" />
        </svg>
    );
}

export default function LiveOriginStrip({ data }: { data: DashboardData }) {
    const { worldData, now, baroStatus } = data;
    const activeBoosters = (worldData?.globalUpgrades ?? []).filter((upgrade) =>
        isWorldStateEntryActive(upgrade, now),
    );

    const cetusState = worldData?.cetusCycle?.state ?? "";
    const isCetusNight = cetusState.trim().toLowerCase() === "night";

    const vallisState = worldData?.vallisCycle?.state ?? "";
    const cambionState = worldData?.cambionCycle?.state ?? "";
    const duviriState = worldData?.duviriCycle?.state ?? "";
    const zarimanState = worldData?.zarimanCycle?.state ?? "";

    const feedStatus = getWorldStateFeedStatus(worldData, data.worldError, Math.max(now, data.worldFetchedAt ?? now));
    const baroTimeLabel = baroStatus.present
        ? baroStatus.timeLeftMs !== null && baroStatus.timeLeftMs > 0
            ? fmtCompactMs(baroStatus.timeLeftMs)
            : "Here now"
        : baroStatus.timeUntilMs > 0
          ? fmtCompactMs(baroStatus.timeUntilMs)
          : "Scheduled";

    return (
        <WorkspacePanel
            aria-label="Live Origin System status"
            className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2.5 sm:px-4"
        >
            <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0 [&>*]:shrink-0">
                {worldData?.officialFallback || feedStatus.kind === "official" || feedStatus.kind === "degraded" || feedStatus.kind === "stale" ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-warning)]/55 bg-[color:var(--wf-warning-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-warning)]">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--wf-warning)]" aria-hidden="true" />
                        <span>{feedStatus.label}</span>
                        <InfoHint label={`About ${feedStatus.label}`}>
                            {feedStatus.detail}
                        </InfoHint>
                    </span>
                ) : null}
                {worldData ? (
                    <>
                        {worldData.cetusCycle && (
                            <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                                    isCetusNight
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)]"
                                }`}
                                title={isCetusNight ? "Plains of Eidolon: Night (Eidolon hunt window)" : "Plains of Eidolon"}
                            >
                                <span
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                        isCetusNight ? "bg-[color:var(--wf-accent-primary)]" : "bg-[color:var(--wf-warning)]"
                                    }`}
                                    aria-hidden="true"
                                />
                                <span className="text-[color:var(--wf-text-dim)]">Cetus</span>
                                <span className="font-semibold">{titleWord(cetusState)}</span>
                                <span className="font-mono text-[10px] tabular-nums opacity-85">
                                    {fmtCycleCountdown(worldData.cetusCycle.expiry, now, worldData.cetusCycle.timeLeft)}
                                </span>
                            </span>
                        )}

                        {worldData.vallisCycle && (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-text)]">
                                <span
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                        vallisState.trim().toLowerCase() === "warm"
                                            ? "bg-[color:var(--wf-warning)]"
                                            : "bg-[color:var(--wf-info)]"
                                    }`}
                                    aria-hidden="true"
                                />
                                <span className="text-[color:var(--wf-text-dim)]">Vallis</span>
                                <span className="font-semibold">{titleWord(vallisState)}</span>
                                <span className="font-mono text-[10px] tabular-nums text-[color:var(--wf-text-muted)]">
                                    {fmtCycleCountdown(worldData.vallisCycle.expiry, now, worldData.vallisCycle.timeLeft)}
                                </span>
                            </span>
                        )}

                        {worldData.cambionCycle && (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-text)]">
                                <span
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                        cambionState.trim().toLowerCase() === "fass"
                                            ? "bg-[color:var(--wf-danger)]"
                                            : "bg-[color:var(--wf-accent-primary)]"
                                    }`}
                                    aria-hidden="true"
                                />
                                <span className="text-[color:var(--wf-text-dim)]">Drift</span>
                                <span className="font-semibold">{titleWord(cambionState)}</span>
                                <span className="font-mono text-[10px] tabular-nums text-[color:var(--wf-text-muted)]">
                                    {fmtCycleCountdown(worldData.cambionCycle.expiry, now, worldData.cambionCycle.timeLeft)}
                                </span>
                            </span>
                        )}

                        {worldData.duviriCycle && (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-text)]">
                                <span
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${getDuviriDotClass(duviriState)}`}
                                    aria-hidden="true"
                                />
                                <span className="text-[color:var(--wf-text-dim)]">Duviri</span>
                                <span className="font-semibold">{titleWord(duviriState)}</span>
                                <span className="font-mono text-[10px] tabular-nums text-[color:var(--wf-text-muted)]">
                                    {fmtCycleCountdown(worldData.duviriCycle.expiry, now)}
                                </span>
                            </span>
                        )}

                        {worldData.zarimanCycle && (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-text)]">
                                <span
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                        zarimanState.trim().toLowerCase().includes("grineer")
                                            ? "bg-[color:var(--wf-danger)]"
                                            : "bg-[color:var(--wf-info)]"
                                    }`}
                                    aria-hidden="true"
                                />
                                <span className="text-[color:var(--wf-text-dim)]">Zariman</span>
                                <span className="font-semibold">
                                    {zarimanState.trim().toLowerCase().includes("grineer")
                                        ? "Grineer"
                                        : zarimanState.trim().toLowerCase().includes("corpus")
                                          ? "Corpus"
                                          : titleWord(zarimanState)}
                                </span>
                                <span className="font-mono text-[10px] tabular-nums text-[color:var(--wf-text-muted)]">
                                    {fmtCycleCountdown(worldData.zarimanCycle.expiry, now, worldData.zarimanCycle.timeLeft)}
                                </span>
                            </span>
                        )}
                    </>
                ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                        <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                data.worldLoading
                                    ? "animate-pulse bg-[color:var(--wf-accent-primary)]"
                                    : "bg-[color:var(--wf-text-dim)]"
                            }`}
                            aria-hidden="true"
                        />
                        <span>
                            {data.worldLoading
                                ? "Connecting to World State…"
                                : "World State offline — showing local timers"}
                        </span>
                        {!data.worldLoading ? (
                            <InfoHint label="About offline reset timers">
                                Reset countdowns fall back to your local clock until live world state reconnects.
                            </InfoHint>
                        ) : null}
                    </span>
                )}

                <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px]">
                    <span className="text-[color:var(--wf-text-dim)]">Daily</span>
                    <span className="font-mono font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                        {data.resets.dailyCountdown}
                    </span>
                </span>

                <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px]">
                    <span className="text-[color:var(--wf-text-dim)]">Weekly</span>
                    <span className="font-mono font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                        {data.resets.weeklyCountdown}
                    </span>
                </span>

                <button
                    type="button"
                    onClick={() => data.navigateTo("world_state")}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors hover:opacity-90 ${
                        baroStatus.present
                            ? "border-[color:var(--wf-warning)]/55 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)]"
                    }`}
                    title={baroStatus.detail}
                >
                    {baroStatus.present ? (
                        <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[color:var(--wf-warning)] opacity-70" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-[color:var(--wf-warning)]" />
                        </span>
                    ) : (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--wf-accent-gold)]" aria-hidden="true" />
                    )}
                    <span className="font-semibold">
                        {baroStatus.present
                            ? `Baro · ${baroStatus.location || "Relay"}`
                            : "Baro"}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums opacity-90">{baroTimeLabel}</span>
                </button>

                {activeBoosters.slice(0, 2).map((booster, index) => (
                    <span
                        key={`${booster.upgrade}-${index}`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-success)]"
                    >
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--wf-success)]" aria-hidden="true" />
                        <span className="max-w-[180px] truncate">{formatBoosterLabel(booster)}</span>
                        {booster.expiry ? (
                            <span className="font-mono text-[10px] tabular-nums opacity-85">
                                {fmtCycleCountdown(booster.expiry, now, booster.eta)}
                            </span>
                        ) : null}
                    </span>
                ))}

                {activeBoosters.length > 2 ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-1 text-[11px] font-semibold text-[color:var(--wf-success)]">
                        +{activeBoosters.length - 2} booster
                        <InfoHint label="More active global boosters">
                            <ul className="space-y-1">
                                {activeBoosters.map((booster, index) => (
                                    <li key={index}>{formatBoosterLabel(booster)}</li>
                                ))}
                            </ul>
                        </InfoHint>
                    </span>
                ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
                <button
                    type="button"
                    onClick={data.refreshWorldState}
                    disabled={data.worldLoading || data.worldRefreshing}
                    aria-label="Sync World State"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:opacity-50"
                >
                    <RefreshIcon spinning={data.worldLoading || data.worldRefreshing} />
                    <span>{data.worldRefreshing ? "Syncing" : "Sync"}</span>
                </button>
                <button
                    type="button"
                    onClick={() => data.navigateTo("world_state")}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-accent-soft)]"
                >
                    <span>World State →</span>
                </button>
            </div>
        </WorkspacePanel>
    );
}
