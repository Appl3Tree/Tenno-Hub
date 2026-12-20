import { useState } from "react";
import { WorkspaceAction, WorkspacePanel } from "../../components/workspace/WorkspaceChrome";
import {
    arbitrationCompletionKey,
    archonHuntCompletionKey,
    isWorldStateEntryActive,
    sortieCompletionKey,
} from "../../lib/worldStateCache";
import { useTrackerStore } from "../../store/store";
import { InfoHint } from "../../ui/components/InfoHint";
import type { DashboardData } from "./useDashboardData";

const ARCHIMEDEA_LABELS: Record<string, string> = {
    CT_LAB: "Deep Archimedea",
    CT_HEX: "Temporal Archimedea",
};

function fmtRemaining(expiry: string | undefined, now: number): string {
    if (!expiry) return "";
    const ms = Date.parse(expiry) - now;
    if (!Number.isFinite(ms) || ms <= 0) return "Soon";
    const totalSeconds = Math.floor(ms / 1000);
    const days = Math.floor(totalSeconds / 86_400);
    const hours = Math.floor((totalSeconds % 86_400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${Math.max(1, minutes)}m`;
}

function ChevronIcon({ open }: { open: boolean }) {
    return (
        <svg
            className={`h-3.5 w-3.5 shrink-0 text-[color:var(--wf-text-dim)] transition-transform ${open ? "rotate-180" : ""}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="m6 9 6 6 6-6" />
        </svg>
    );
}

function getArchonShardBadge(boss: string): { label: string; className: string } | null {
    const normalized = boss.toLowerCase();
    if (normalized.includes("amar")) {
        return {
            label: "Crimson Shard",
            className: "border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]",
        };
    }
    if (normalized.includes("nira")) {
        return {
            label: "Amber Shard",
            className: "border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
        };
    }
    if (normalized.includes("boreal")) {
        return {
            label: "Azure Shard",
            className: "border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
        };
    }
    return null;
}

export default function LiveActivitiesCard({ data }: { data: DashboardData }) {
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const { worldData, now, doneWorldStateActivityInstances } = data;
    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);

    function toggleSection(key: string) {
        setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
    }

    const sortie = worldData?.sortie && isWorldStateEntryActive(worldData.sortie, now) ? worldData.sortie : null;
    const archonHunt =
        worldData?.archonHunt && isWorldStateEntryActive(worldData.archonHunt, now) ? worldData.archonHunt : null;
    const arbitration =
        worldData?.arbitration && isWorldStateEntryActive(worldData.arbitration, now) ? worldData.arbitration : null;
    const steelPath =
        worldData?.steelPath?.currentReward &&
        (!worldData.steelPath.expiry || isWorldStateEntryActive({ expiry: worldData.steelPath.expiry }, now))
            ? worldData.steelPath
            : null;
    const activeArchimedeas = (worldData?.archimedeas ?? []).filter((a) =>
        isWorldStateEntryActive({ expiry: a.endDate, expired: a.expired }, now),
    );
    const hasCircuit = data.circuit.normalChoices.length > 0 || data.circuit.hardChoices.length > 0;

    const sortieKey = sortie ? sortieCompletionKey(sortie) : null;
    const archonKey = archonHunt ? archonHuntCompletionKey(archonHunt) : null;
    const arbKey = arbitration ? arbitrationCompletionKey(arbitration) : null;

    const sortieDone = Boolean(sortieKey && doneWorldStateActivityInstances.includes(sortieKey));
    const archonDone = Boolean(archonKey && doneWorldStateActivityInstances.includes(archonKey));
    const arbDone = Boolean(arbKey && doneWorldStateActivityInstances.includes(arbKey));

    const archonShard = archonHunt ? getArchonShardBadge(archonHunt.boss) : null;
    const hasAnyRow = Boolean(sortie || archonHunt || arbitration || activeArchimedeas.length > 0 || steelPath || hasCircuit);

    return (
        <WorkspacePanel
            className="flex h-full min-w-0 flex-col justify-between gap-3 p-5 sm:p-6"
            aria-labelledby="live-activities-title"
        >
            <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <div>
                        <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">
                            Live intel
                        </div>
                        <h2
                            id="live-activities-title"
                            className="mt-0.5 text-base font-bold tracking-tight text-[color:var(--wf-text-strong)]"
                        >
                            Right Now in Warframe
                        </h2>
                    </div>
                    <button
                        type="button"
                        onClick={() => data.navigateTo("world_state")}
                        className="rounded-lg px-2 py-1 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-accent-soft)]"
                    >
                        World State →
                    </button>
                </div>

                {!worldData ? (
                    <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
                        <p className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                            {data.worldLoading
                                ? "Connecting to the Origin System world state feed…"
                                : "World State feed is currently offline. Refresh to pull Sortie, Archon Hunt, Arbitration, and Circuit rotations."}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            <WorkspaceAction
                                variant="primary"
                                onClick={data.refreshWorldState}
                                disabled={data.worldLoading || data.worldRefreshing}
                                className="px-3 py-1.5 text-xs"
                            >
                                {data.worldRefreshing ? "Refreshing…" : "Refresh World State"}
                            </WorkspaceAction>
                            <WorkspaceAction
                                onClick={() => data.navigateTo("world_state")}
                                className="px-3 py-1.5 text-xs"
                            >
                                Open World State
                            </WorkspaceAction>
                        </div>
                    </div>
                ) : hasAnyRow ? (
                    <div className="divide-y divide-[color:var(--wf-border-subtle)] overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                        {/* Sortie */}
                        {sortie && (
                            <div>
                                <button
                                    type="button"
                                    aria-expanded={Boolean(expanded.sortie)}
                                    onClick={() => toggleSection("sortie")}
                                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs transition-colors hover:bg-[color:var(--wf-hover)]"
                                >
                                    <span className="w-24 shrink-0 font-semibold text-[color:var(--wf-text-dim)]">
                                        Sortie{" "}
                                        {sortieKey ? (
                                            <span
                                                role="button"
                                                tabIndex={0}
                                                aria-label={sortieDone ? "Mark Sortie incomplete" : "Mark Sortie completed"}
                                                title={sortieDone ? "Mark incomplete" : "Mark completed"}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setWorldStateActivityInstanceDone(sortieKey, !sortieDone);
                                                }}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ") {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        setWorldStateActivityInstanceDone(sortieKey, !sortieDone);
                                                    }
                                                }}
                                                className={`inline-flex h-4 w-4 items-center justify-center rounded border text-[10px] transition-colors cursor-pointer ${
                                                    sortieDone
                                                        ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                        : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)]"
                                                }`}
                                            >
                                                ✓
                                            </span>
                                        ) : null}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate text-[color:var(--wf-text-strong)]">
                                        <span className="font-semibold">{sortie.boss}</span>
                                        {sortie.variants.length > 0 ? (
                                            <span className="text-[color:var(--wf-text-muted)]">
                                                {" "}· {sortie.variants.map((v) => v.missionType).join(" · ")}
                                            </span>
                                        ) : null}
                                    </span>
                                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                        {fmtRemaining(sortie.expiry, now)}
                                    </span>
                                    <ChevronIcon open={Boolean(expanded.sortie)} />
                                </button>
                                {expanded.sortie && sortie.variants.length > 0 ? (
                                    <div className="space-y-1.5 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5">
                                        {sortie.variants.map((variant, index) => (
                                            <div
                                                key={`${variant.node}-${index}`}
                                                className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                                title={variant.modifierDescription || variant.modifier}
                                            >
                                                <div className="min-w-0 truncate">
                                                    <span className="font-mono text-[color:var(--wf-text-dim)]">{index + 1}.</span>{" "}
                                                    <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                        {variant.missionType}
                                                    </span>{" "}
                                                    <span className="text-[color:var(--wf-text-muted)]">· {variant.node}</span>
                                                </div>
                                                {variant.modifier ? (
                                                    <span className="rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-2 py-px text-[10px] font-medium text-[color:var(--wf-warning)]">
                                                        {variant.modifier}
                                                    </span>
                                                ) : null}
                                            </div>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                        )}

                        {/* Archon Hunt */}
                        {archonHunt && (
                            <div>
                                <button
                                    type="button"
                                    aria-expanded={Boolean(expanded.archon)}
                                    onClick={() => toggleSection("archon")}
                                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs transition-colors hover:bg-[color:var(--wf-hover)]"
                                >
                                    <span className="w-24 shrink-0 font-semibold text-[color:var(--wf-text-dim)]">
                                        Archon Hunt{" "}
                                        {archonKey ? (
                                            <span
                                                role="button"
                                                tabIndex={0}
                                                aria-label={archonDone ? "Mark Archon Hunt incomplete" : "Mark Archon Hunt completed"}
                                                title={archonDone ? "Mark incomplete" : "Mark completed"}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setWorldStateActivityInstanceDone(archonKey, !archonDone);
                                                }}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ") {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        setWorldStateActivityInstanceDone(archonKey, !archonDone);
                                                    }
                                                }}
                                                className={`inline-flex h-4 w-4 items-center justify-center rounded border text-[10px] transition-colors cursor-pointer ${
                                                    archonDone
                                                        ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                        : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)]"
                                                }`}
                                            >
                                                ✓
                                            </span>
                                        ) : null}
                                    </span>
                                    <span className="flex min-w-0 flex-1 items-center gap-2">
                                        <span className="truncate font-semibold text-[color:var(--wf-text-strong)]">
                                            {archonHunt.boss}
                                        </span>
                                        {archonShard ? (
                                            <span
                                                className={`shrink-0 rounded-full border px-2 py-px text-[10px] font-semibold ${archonShard.className}`}
                                            >
                                                {archonShard.label}
                                            </span>
                                        ) : null}
                                    </span>
                                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                        {fmtRemaining(archonHunt.expiry, now)}
                                    </span>
                                    <ChevronIcon open={Boolean(expanded.archon)} />
                                </button>
                                {expanded.archon && archonHunt.missions.length > 0 ? (
                                    <div className="space-y-1.5 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5">
                                        {archonHunt.missions.map((mission, index) => (
                                            <div key={`${mission.node}-${index}`} className="text-[11px]">
                                                <span className="font-mono text-[color:var(--wf-text-dim)]">{index + 1}.</span>{" "}
                                                <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                    {mission.type}
                                                </span>{" "}
                                                <span className="text-[color:var(--wf-text-muted)]">· {mission.node}</span>
                                            </div>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                        )}

                        {/* Arbitration */}
                        {arbitration && (
                            <div className="flex items-center gap-2.5 px-3 py-2.5 text-xs">
                                <span className="w-24 shrink-0 font-semibold text-[color:var(--wf-text-dim)]">
                                    Arbitration{" "}
                                    {arbKey ? (
                                        <button
                                            type="button"
                                            aria-label={arbDone ? "Mark Arbitration incomplete" : "Mark Arbitration completed"}
                                            title={arbDone ? "Mark incomplete" : "Mark completed"}
                                            onClick={() => setWorldStateActivityInstanceDone(arbKey, !arbDone)}
                                            className={`inline-flex h-4 w-4 items-center justify-center rounded border text-[10px] transition-colors cursor-pointer ${
                                                arbDone
                                                    ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                    : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)]"
                                            }`}
                                        >
                                            ✓
                                        </button>
                                    ) : null}
                                </span>
                                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                    <span className="truncate font-semibold text-[color:var(--wf-text-strong)]">
                                        {arbitration.node} · {arbitration.type}
                                    </span>
                                    {arbitration.isSteel ? (
                                        <span className="shrink-0 rounded-full border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] px-1.5 py-px text-[10px] font-bold text-[color:var(--wf-danger)]">
                                            SP
                                        </span>
                                    ) : null}
                                    {arbitration.enemy ? (
                                        <InfoHint label="Arbitration details">
                                            Enemy faction: {arbitration.enemy}
                                            {arbitration.isSteel ? " · Steel Path variant" : ""}
                                        </InfoHint>
                                    ) : null}
                                </div>
                                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                    {fmtRemaining(arbitration.expiry, now)}
                                </span>
                            </div>
                        )}

                        {/* Archimedeas */}
                        {activeArchimedeas.map((arch) => {
                            const archKey = `archimedea:${arch.tag}:${arch.endDate ?? ""}`;
                            const archDone = doneWorldStateActivityInstances.includes(archKey);
                            const archLabel = ARCHIMEDEA_LABELS[arch.tag] ?? arch.tag;
                            return (
                                <div key={arch.tag} className="flex items-center justify-between gap-2.5 px-3 py-2.5 text-xs">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5 font-semibold text-[color:var(--wf-text-strong)]">
                                            <span>{archLabel}</span>
                                            <button
                                                type="button"
                                                aria-label={archDone ? `Mark ${archLabel} incomplete` : `Mark ${archLabel} completed`}
                                                title={archDone ? "Mark incomplete" : "Mark completed"}
                                                onClick={() => setWorldStateActivityInstanceDone(archKey, !archDone)}
                                                className={`inline-flex h-4 w-4 items-center justify-center rounded border text-[10px] transition-colors cursor-pointer ${
                                                    archDone
                                                        ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                        : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)]"
                                                }`}
                                            >
                                                ✓
                                            </button>
                                        </div>
                                        <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                            {arch.variants.length} mission{arch.variants.length === 1 ? "" : "s"}
                                        </div>
                                    </div>
                                    {arch.endDate ? (
                                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                            {fmtRemaining(arch.endDate, now)}
                                        </span>
                                    ) : null}
                                </div>
                            );
                        })}

                        {/* Teshin (Steel Path) */}
                        {steelPath?.currentReward && (
                            <div className="flex items-center gap-2.5 px-3 py-2.5 text-xs">
                                <span className="w-24 shrink-0 font-semibold text-[color:var(--wf-text-dim)]">
                                    Teshin (SP)
                                </span>
                                <span className="min-w-0 flex-1 truncate">
                                    <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                        {steelPath.currentReward.name}
                                    </span>
                                    {steelPath.currentReward.cost > 0 ? (
                                        <span className="text-[color:var(--wf-text-muted)]">
                                            {" "}· {steelPath.currentReward.cost} Steel Essence
                                        </span>
                                    ) : null}
                                </span>
                                {steelPath.expiry ? (
                                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                        {fmtRemaining(steelPath.expiry, now)}
                                    </span>
                                ) : null}
                            </div>
                        )}

                        {/* Duviri Circuit */}
                        {hasCircuit && (
                            <div>
                                <button
                                    type="button"
                                    aria-expanded={Boolean(expanded.circuit)}
                                    onClick={() => toggleSection("circuit")}
                                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs transition-colors hover:bg-[color:var(--wf-hover)]"
                                >
                                    <span className="w-24 shrink-0 font-semibold text-[color:var(--wf-text-dim)]">
                                        Duviri Circuit
                                    </span>
                                    <span className="min-w-0 flex-1 truncate text-[color:var(--wf-text-strong)]">
                                        {data.circuit.normalChoices.length > 0 ? (
                                            <span>{data.circuit.normalChoices.join(", ")}</span>
                                        ) : null}
                                        {data.circuit.normalChoices.length > 0 && data.circuit.hardChoices.length > 0 ? (
                                            <span className="text-[color:var(--wf-text-muted)]"> · </span>
                                        ) : null}
                                        {data.circuit.hardChoices.length > 0 ? (
                                            <span className="text-[color:var(--wf-text-muted)]">
                                                SP: {data.circuit.hardChoices.slice(0, 3).join(", ")}
                                                {data.circuit.hardChoices.length > 3 ? "…" : ""}
                                            </span>
                                        ) : null}
                                    </span>
                                    <ChevronIcon open={Boolean(expanded.circuit)} />
                                </button>
                                {expanded.circuit ? (
                                    <div className="space-y-2 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5">
                                        {data.circuit.normalChoices.length > 0 ? (
                                            <div>
                                                <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                                    Normal — Warframes
                                                </div>
                                                <div className="flex flex-wrap gap-1">
                                                    {data.circuit.normalChoices.map((name) => (
                                                        <span
                                                            key={name}
                                                            className="rounded-full border border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] px-2 py-px text-[10px] font-medium text-[color:var(--wf-info)]"
                                                        >
                                                            {name}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : null}
                                        {data.circuit.hardChoices.length > 0 ? (
                                            <div>
                                                <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                                    Steel Path — Incarnons
                                                </div>
                                                <div className="flex flex-wrap gap-1">
                                                    {data.circuit.hardChoices.map((name) => (
                                                        <span
                                                            key={name}
                                                            className="rounded-full border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] px-2 py-px text-[10px] font-medium text-[color:var(--wf-danger)]"
                                                        >
                                                            {name}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : null}
                                    </div>
                                ) : null}
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-3 text-xs text-[color:var(--wf-text-muted)]">
                        No active rotation intel right now. Open World State for fissures, bounties, and events.
                    </div>
                )}
            </div>

            {data.opportunities.length > 0 ? (
                <div className="rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] p-3">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[color:var(--wf-accent-text)]">
                            {data.opportunities.length} live{" "}
                            {data.opportunities.length === 1 ? "mission matches" : "missions match"} your goals
                        </span>
                        <button
                            type="button"
                            onClick={() => data.navigateTo("world_state")}
                            className="shrink-0 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:underline"
                        >
                            View all →
                        </button>
                    </div>
                    <div className="mt-2 space-y-1">
                        {data.opportunities.slice(0, 2).map((opp) => (
                            <button
                                key={opp.id}
                                type="button"
                                disabled={opp.accessState === "locked"}
                                onClick={() => data.navigateTo(opp.targetPage)}
                                title={opp.lockReason ?? opp.subtitle}
                                className="flex w-full items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-left text-xs transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] disabled:opacity-55"
                            >
                                <span className="min-w-0 flex-1 truncate font-medium text-[color:var(--wf-text-strong)]">
                                    {opp.title}
                                </span>
                                <span className="shrink-0 truncate text-[11px] text-[color:var(--wf-text-muted)]">
                                    {opp.matchReasons[0] ?? opp.subtitle}
                                </span>
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}
        </WorkspacePanel>
    );
}
