import { useMemo, useState } from "react";
import {
    resolveInvasionHighlightTag,
    resolveRareHighlightTag,
} from "../../app/layout/liveBellSummary";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import {
    CompletedActivityDrawer,
    type CompletedDrawerRow,
} from "../../components/worldState/CompletedActivityDrawer";
import { InvasionSideRewards } from "../../components/worldState/InvasionRewardDisplay";
import { WorkspaceAction, WorkspacePanel } from "../../components/workspace/WorkspaceChrome";
import { PR } from "../../domain/ids/prereqIds";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import type { SyndicateState } from "../../domain/types";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { useInvasionMarketPrices } from "../../lib/warframeMarket";
import {
    alertCompletionKey,
    arbitrationCompletionKey,
    archonHuntCompletionKey,
    descendiaCompletionKey,
    eventCompletionKey,
    getArchimedeaMeta,
    getDescendiaRotationToken,
    getInvasionCompletionPercent,
    isWorldStateEntryActive,
    sortieCompletionKey,
} from "../../lib/worldStateCache";
import { useTrackerStore } from "../../store/store";
import type { DashboardData } from "./useDashboardData";

const EMPTY_BOOL_RECORD: Record<string, boolean> = {};
const EMPTY_NUM_RECORD: Record<string, number> = {};
const EMPTY_SYNDICATES: SyndicateState[] = [];

type IntelTabId = "rotations" | "alerts" | "invasions" | "nightwave";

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

function formatAlertLevelRange(minLevel?: number, maxLevel?: number): string | null {
    const hasMin = typeof minLevel === "number" && Number.isFinite(minLevel) && minLevel > 0;
    const hasMax = typeof maxLevel === "number" && Number.isFinite(maxLevel) && maxLevel > 0;
    if (hasMin && hasMax) return minLevel === maxLevel ? `Lv ${minLevel}` : `Lv ${minLevel}–${maxLevel}`;
    if (hasMin) return `Lv ${minLevel}+`;
    if (hasMax) return `Lv ≤${maxLevel}`;
    return null;
}

function getArchonShardBadge(boss: string): {
    label: string;
    shardName: string;
    catalogId: string;
    className: string;
} | null {
    const normalized = boss.toLowerCase();
    if (normalized.includes("amar")) {
        return {
            label: "Crimson Shard",
            shardName: "Crimson Archon Shard",
            catalogId: "items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmar",
            className: "border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]",
        };
    }
    if (normalized.includes("nira")) {
        return {
            label: "Amber Shard",
            shardName: "Amber Archon Shard",
            catalogId: "items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalNira",
            className: "border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
        };
    }
    if (normalized.includes("boreal")) {
        return {
            label: "Azure Shard",
            shardName: "Azure Archon Shard",
            catalogId: "items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalBoreal",
            className: "border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
        };
    }
    return null;
}

function resolveLiveRewardThumb(rawLabel: string): { name: string; catalogId?: string } | null {
    const primary = rawLabel
        .split(/\s*[+·,/]\s*/)[0]
        ?.replace(/\s*\([^)]*%\)\s*$/i, "")
        .replace(/\s*[×x]\s*\d[\d,]*/gi, "")
        .replace(/^\d[\d,]*\s*[×x]?\s+/i, "")
        .trim();
    if (!primary || primary.length < 2) return null;
    const lower = primary.toLowerCase();
    if (/^no item/i.test(lower) || /^battle pay$/i.test(lower)) return null;
    if (/^riven cipher$/i.test(lower)) {
        return { name: "Veiled Riven Cipher", catalogId: "items:/Lotus/Types/Items/MiscItems/RivenIdentifier" };
    }
    if (/\bshotgun riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusShotgunRandomModRare" };
    if (/\brifle riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare" };
    if (/\bpistol riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusPistolRandomModRare" };
    if (/\bmelee riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/PlayerMeleeWeaponRandomModRare" };
    if (/\bzaw riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusModularMeleeRandomModRare" };
    if (/\bkitgun riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusModularPistolRandomModRare" };
    if (/\barchgun riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusArchgunRandomModRare" };
    if (/\b(companion|sentinel).*riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod" };
    if (/\briven mod\b/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare" };
    if (/\brelic pack\b/i.test(lower)) {
        const eraMatch = /\b(lith|meso|neo|axi|requiem|vanguard|omnia)\b/i.exec(primary);
        return { name: `${eraMatch?.[1] ?? "Axi"} Relic` };
    }
    if (/\bcredits?\b/i.test(lower) && !/\bnightwave\b/i.test(lower)) return { name: "Credits", catalogId: "currency:credits" };
    if (/\bendo\b/i.test(lower)) return { name: "Endo", catalogId: "currency:endo" };
    if (/\bkuva\b/i.test(lower) && !/\b(lich|weapon|bramma|nukor|hek|zarr|kohmak|tonkor|chakkhurr|karak|seers?|shildeg|ayanga|grattler|hind|drakgoon|kraken|quartakk|stubbas?|sobek|o?gris)\b/i.test(lower)) {
        return { name: "Kuva", catalogId: "items:/Lotus/Types/Items/MiscItems/Kuva" };
    }
    if (/\bsteel essence\b/i.test(lower)) return { name: "Steel Essence", catalogId: "items:/Lotus/Types/Items/MiscItems/SteelEssence" };
    if (/\bplatinum\b/i.test(lower)) return { name: "Platinum", catalogId: "currency:platinum" };
    if (/\bregal aya\b/i.test(lower)) return { name: "Regal Aya", catalogId: "currency:regal-aya" };
    if (/\baya\b/i.test(lower)) return { name: "Aya", catalogId: "items:/Lotus/Types/Items/MiscItems/SchismKey" };
    return { name: primary };
}

function getCircuitIncarnonName(choice: string): string {
    return /incarnon/i.test(choice) ? choice : `${choice} Incarnon Genesis`;
}

export default function LiveActivitiesCard({ data, initialTab }: { data: DashboardData; initialTab?: IntelTabId }) {
    const [activeTab, setActiveTab] = useState<IntelTabId>(initialTab ?? "rotations");
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const [completedOpenByTab, setCompletedOpenByTab] = useState<Record<Exclude<IntelTabId, "rotations">, boolean>>({
        alerts: false,
        invasions: false,
        nightwave: false,
    });
    const { worldData, now, doneWorldStateActivityInstances } = data;
    const invasionMarketPrices = useInvasionMarketPrices();

    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);
    const storeToggleInvasionDone = useTrackerStore((s) => s.toggleInvasionDone);
    const storeToggleNightwaveDone = useTrackerStore((s) => s.toggleNightwaveChallengeDone);
    const storeToggleEventDone = useTrackerStore((s) => s.toggleEventInstanceDone);
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const completedPrereqsBase = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_BOOL_RECORD);
    const syndicates = useTrackerStore((s) => s.state.syndicates ?? EMPTY_SYNDICATES);
    const masteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const nodeCompleted = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_BOOL_RECORD);
    const steelPathNodeCompleted = useTrackerStore((s) => s.state.missions?.steelPathNodeCompleted ?? EMPTY_BOOL_RECORD);
    const railjackIntrinsics = useTrackerStore((s) => s.state.intrinsics?.railjack ?? EMPTY_NUM_RECORD);
    const inventory = useTrackerStore((s) => s.state.inventory);
    const inventoryCounts = inventory?.counts ?? EMPTY_NUM_RECORD;
    const accountObservations = useTrackerStore((s) => s.state.accountObservations);
    const mastery = useTrackerStore((s) => s.state.mastery);
    const masteredItems = mastery?.mastered ?? EMPTY_BOOL_RECORD;

    const hasOldPeaceAccess = useMemo(() => {
        const merged = deriveCompletedMap(
            completedPrereqsBase,
            syndicates,
            masteryRank,
            nodeCompleted,
            railjackIntrinsics,
            inventoryCounts,
            accountObservations,
            steelPathNodeCompleted,
            undefined,
            masteredItems,
        );
        return Boolean(merged[PR.THE_OLD_PEACE]);
    }, [
        completedPrereqsBase,
        syndicates,
        masteryRank,
        nodeCompleted,
        railjackIntrinsics,
        inventoryCounts,
        accountObservations,
        steelPathNodeCompleted,
        masteredItems,
    ]);

    const toggleInvasionDone = data.toggleInvasionDone ?? storeToggleInvasionDone;
    const toggleNightwaveDone = data.toggleNightwaveChallengeDone ?? storeToggleNightwaveDone;
    const toggleEventDone = data.toggleEventInstanceDone ?? storeToggleEventDone;

    const doneInvasions = useMemo(() => new Set(data.doneInvasions ?? []), [data.doneInvasions]);
    const doneNightwave = useMemo(() => new Set(data.doneNightwaveChallenges ?? []), [data.doneNightwaveChallenges]);
    const doneEvents = useMemo(() => new Set(data.doneEventInstances ?? []), [data.doneEventInstances]);
    const doneActivities = useMemo(() => new Set(doneWorldStateActivityInstances ?? []), [doneWorldStateActivityInstances]);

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
    const descendiaRotation =
        worldData?.descendiaRotation
        && (!worldData.descendiaRotation.expiry
            || isWorldStateEntryActive({ expiry: worldData.descendiaRotation.expiry }, now))
            ? worldData.descendiaRotation
            : null;
    const descendiaToken = descendiaRotation ? getDescendiaRotationToken(descendiaRotation) : null;
    const descendiaNormalKey = descendiaToken ? descendiaCompletionKey(descendiaToken, "normal", "full") : null;
    const descendiaSpKey = descendiaToken ? descendiaCompletionKey(descendiaToken, "sp", "full") : null;
    const descendiaNormalDone = Boolean(descendiaNormalKey && doneActivities.has(descendiaNormalKey));
    const descendiaSpDone = Boolean(descendiaSpKey && doneActivities.has(descendiaSpKey));
    const descendiaSpoilerGated = spoilerProtection && !hasOldPeaceAccess;

    const openDescendiaWorkspace = () => {
        window.location.hash = "#/world-state?tab=descendia";
        data.navigateTo("world_state");
    };

    const hasCircuit = data.circuit.normalChoices.length > 0 || data.circuit.hardChoices.length > 0;

    const sortieKey = sortie ? sortieCompletionKey(sortie) : null;
    const archonKey = archonHunt ? archonHuntCompletionKey(archonHunt) : null;
    const arbKey = arbitration ? arbitrationCompletionKey(arbitration) : null;

    const sortieDone = Boolean(sortieKey && doneActivities.has(sortieKey));
    const archonDone = Boolean(archonKey && doneActivities.has(archonKey));
    const arbDone = Boolean(arbKey && doneActivities.has(arbKey));

    const archonShard = archonHunt ? getArchonShardBadge(archonHunt.boss) : null;
    const hasAnyRow = Boolean(
        sortie
        || archonHunt
        || arbitration
        || activeArchimedeas.length > 0
        || descendiaRotation
        || steelPath
        || hasCircuit,
    );

    const visibleAlerts = useMemo(() => data.visibleAlerts ?? [], [data.visibleAlerts]);
    const visibleEvents = useMemo(() => data.visibleEvents ?? [], [data.visibleEvents]);
    const visibleInvasions = useMemo(() => data.visibleInvasions ?? [], [data.visibleInvasions]);

    const pendingAlerts = useMemo(
        () =>
            visibleAlerts.filter((alert) => {
                const key = alertCompletionKey(alert);
                return !(key && doneActivities.has(key));
            }),
        [doneActivities, visibleAlerts],
    );
    const doneAlerts = useMemo(
        () =>
            visibleAlerts.filter((alert) => {
                const key = alertCompletionKey(alert);
                return Boolean(key && doneActivities.has(key));
            }),
        [doneActivities, visibleAlerts],
    );
    const pendingEvents = useMemo(
        () =>
            visibleEvents.filter((event) => {
                const key = eventCompletionKey(event);
                return !(key && doneEvents.has(key));
            }),
        [doneEvents, visibleEvents],
    );
    const doneEventsList = useMemo(
        () =>
            visibleEvents.filter((event) => {
                const key = eventCompletionKey(event);
                return Boolean(key && doneEvents.has(key));
            }),
        [doneEvents, visibleEvents],
    );

    const invasionsWithTags = useMemo(
        () =>
            visibleInvasions.map((inv) => ({
                inv,
                highlightTag: resolveInvasionHighlightTag(inv, inventory, mastery),
                pct: Math.max(0, Math.min(100, getInvasionCompletionPercent(inv))),
                isDone: doneInvasions.has(inv.id),
            })),
        [doneInvasions, inventory, mastery, visibleInvasions],
    );
    const pendingInvasions = useMemo(
        () =>
            invasionsWithTags
                .filter((entry) => !entry.isDone)
                .sort((left, right) => {
                    if ((left.highlightTag !== null) !== (right.highlightTag !== null)) {
                        return left.highlightTag !== null ? -1 : 1;
                    }
                    return right.pct - left.pct;
                }),
        [invasionsWithTags],
    );
    const doneInvasionsList = useMemo(
        () => invasionsWithTags.filter((entry) => entry.isDone),
        [invasionsWithTags],
    );

    const sortedNightwave = useMemo(() => {
        const acts = [...(data.visibleNightwave ?? [])];
        return acts.sort((a, b) => {
            const rankDiff = (b.isElite ? 3 : b.isDaily ? 1 : 2) - (a.isElite ? 3 : a.isDaily ? 1 : 2);
            if (rankDiff !== 0) return rankDiff;
            return b.reputation - a.reputation;
        });
    }, [data.visibleNightwave]);
    const pendingNightwave = useMemo(
        () => sortedNightwave.filter((act) => !doneNightwave.has(act.id)),
        [doneNightwave, sortedNightwave],
    );
    const doneNightwaveList = useMemo(
        () => sortedNightwave.filter((act) => doneNightwave.has(act.id)),
        [doneNightwave, sortedNightwave],
    );

    const doneAlertRows = useMemo<CompletedDrawerRow[]>(
        () => [
            ...doneAlerts.map((alert) => {
                const key = alertCompletionKey(alert);
                const rewardText =
                    alert.reward ||
                    (alert.items.length > 0
                        ? alert.items.join(" · ")
                        : alert.credits > 0
                          ? `${alert.credits.toLocaleString()} Credits`
                          : "");
                return {
                    key: `alert:${alert.id}`,
                    label: rewardText || alert.missionType || alert.description || "Alert",
                    meta: alert.node || fmtRemaining(alert.expiry, now) || undefined,
                    undoAriaLabel: `Mark alert not done: ${alert.node || alert.missionType}`,
                    onUndo: () => {
                        if (key) setWorldStateActivityInstanceDone(key, false);
                    },
                };
            }),
            ...doneEventsList.map((event) => {
                const key = eventCompletionKey(event);
                return {
                    key: `event:${event.id}`,
                    label: event.description || event.tooltip || "World Event",
                    meta: (event.node ?? event.victimNode) || fmtRemaining(event.expiry, now) || undefined,
                    undoAriaLabel: `Mark event not done: ${event.description}`,
                    onUndo: () => {
                        if (key) toggleEventDone(key);
                    },
                };
            }),
        ],
        [doneAlerts, doneEventsList, now, setWorldStateActivityInstanceDone, toggleEventDone],
    );

    const doneInvasionRows = useMemo<CompletedDrawerRow[]>(
        () =>
            doneInvasionsList.map(({ inv, pct }) => ({
                key: inv.id,
                label: inv.displayLabel || inv.node,
                meta: `${pct.toFixed(0)}%`,
                undoAriaLabel: `Mark invasion not done: ${inv.node}`,
                onUndo: () => toggleInvasionDone(inv.id),
            })),
        [doneInvasionsList, toggleInvasionDone],
    );

    const doneNightwaveRows = useMemo<CompletedDrawerRow[]>(
        () =>
            doneNightwaveList.map((act) => ({
                key: act.id,
                label: act.title,
                meta: `+${act.reputation.toLocaleString()}`,
                undoAriaLabel: `Mark Nightwave act not done: ${act.title}`,
                onUndo: () => toggleNightwaveDone(act.id),
            })),
        [doneNightwaveList, toggleNightwaveDone],
    );

    const doneAlertIds = useMemo(() => new Set(doneAlerts.map((alert) => alert.id)), [doneAlerts]);
    const doneEventIds = useMemo(() => new Set(doneEventsList.map((event) => event.id)), [doneEventsList]);
    const pendingOpportunities = useMemo(
        () =>
            (data.opportunities ?? []).filter((opp) => {
                if (opp.id.startsWith("invasion:")) {
                    return !doneInvasions.has(opp.id.slice("invasion:".length));
                }
                if (opp.id.startsWith("alert:")) {
                    return !doneAlertIds.has(opp.id.slice("alert:".length));
                }
                if (opp.id.startsWith("event:")) {
                    return !doneEventIds.has(opp.id.slice("event:".length));
                }
                return true;
            }),
        [data.opportunities, doneAlertIds, doneEventIds, doneInvasions],
    );

    function toggleCompletedDrawer(tabId: Exclude<IntelTabId, "rotations">) {
        setCompletedOpenByTab((prev) => ({ ...prev, [tabId]: !prev[tabId] }));
    }

    const pendingAlertsAndEventsCount = pendingAlerts.length + pendingEvents.length;
    const isColdOfficialFallback = Boolean(worldData?.officialFallback && !worldData.apiTimestamp);

    const tabs: Array<{ id: IntelTabId; label: string; count?: number }> = [
        { id: "rotations", label: "Rotations" },
        { id: "alerts", label: "Alerts & Events", count: pendingAlertsAndEventsCount },
        { id: "invasions", label: "Invasions", count: pendingInvasions.length },
        { id: "nightwave", label: "Nightwave", count: pendingNightwave.length },
    ];

    return (
        <WorkspacePanel
            className="flex h-full min-w-0 flex-col justify-between gap-3 p-5 sm:p-6"
            aria-labelledby="live-activities-title"
        >
            <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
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
                        className="inline-flex min-h-[40px] items-center rounded-lg px-2.5 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-accent-soft)]"
                    >
                        World State →
                    </button>
                </div>

                {worldData ? (
                    <div
                        role="tablist"
                        aria-label="Live intel categories"
                        className="grid grid-cols-2 gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-1 sm:grid-cols-4"
                    >
                        {tabs.map((tab) => {
                            const selected = activeTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={selected}
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                                        selected
                                            ? "border border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                            : "border border-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                    }`}
                                >
                                    <span className="truncate">{tab.label}</span>
                                    {typeof tab.count === "number" ? (
                                        <span className="shrink-0 rounded-full bg-[color:var(--wf-surface-1)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[color:var(--wf-text-dim)]">
                                            {tab.count}
                                        </span>
                                    ) : null}
                                </button>
                            );
                        })}
                    </div>
                ) : null}

                {worldData && data.worldError ? (
                    <div className="rounded-lg border border-[color:var(--wf-warning)] bg-[color:var(--wf-warning-soft)] px-3 py-2 text-xs text-[color:var(--wf-warning)]">
                        {worldData.officialFallback ? data.worldError : "Using last saved World State — refresh failed."}
                    </div>
                ) : null}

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
                                className="min-h-[40px] px-3 py-1.5 text-xs"
                            >
                                {data.worldRefreshing ? "Refreshing…" : "Refresh World State"}
                            </WorkspaceAction>
                            <WorkspaceAction
                                onClick={() => data.navigateTo("world_state")}
                                className="min-h-[40px] px-3 py-1.5 text-xs"
                            >
                                Open World State
                            </WorkspaceAction>
                        </div>
                    </div>
                ) : activeTab === "rotations" ? (
                    hasAnyRow ? (
                        <div className="divide-y divide-[color:var(--wf-border-subtle)] overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                            {/* Sortie */}
                            {sortie && (
                                <div>
                                    <div className="flex items-center gap-1 pr-2">
                                        {sortieKey ? (
                                            <button
                                                type="button"
                                                aria-pressed={sortieDone}
                                                aria-label={sortieDone ? "Mark Sortie incomplete" : "Mark Sortie completed"}
                                                onClick={() => setWorldStateActivityInstanceDone(sortieKey, !sortieDone)}
                                                className={`ml-2 flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border text-xs transition-colors ${
                                                    sortieDone
                                                        ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text-strong)]"
                                                }`}
                                            >
                                                ✓
                                            </button>
                                        ) : null}
                                        <button
                                            type="button"
                                            aria-expanded={Boolean(expanded.sortie)}
                                            onClick={() => toggleSection("sortie")}
                                            className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-xs transition-colors hover:bg-[color:var(--wf-hover)]"
                                        >
                                            <span className="w-20 shrink-0 font-semibold text-[color:var(--wf-text-dim)]">
                                                Sortie
                                            </span>
                                            <span className={`min-w-0 flex-1 truncate ${sortieDone ? "text-[color:var(--wf-text-dim)] line-through" : "text-[color:var(--wf-text-strong)]"}`}>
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
                                            <svg
                                                className={`h-3.5 w-3.5 shrink-0 text-[color:var(--wf-text-dim)] transition-transform ${expanded.sortie ? "rotate-180" : ""}`}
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
                                        </button>
                                    </div>
                                    {expanded.sortie ? (
                                        <div className="space-y-2 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5">
                                            <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                <strong className="text-[color:var(--wf-text-strong)]">What is this:</strong> Daily 3-mission sequence (Lv 50–100) for Riven Mods, Endo, Ayatan Sculptures &amp; Forma.{" "}
                                                <span className="text-[color:var(--wf-text-dim)]">Start: Navigation → Sortie tab (requires The War Within).</span>
                                            </div>
                                            {sortie.variants.map((variant, index) => (
                                                <div
                                                    key={`${variant.node}-${index}`}
                                                    className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5 text-[11px]"
                                                >
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="min-w-0">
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
                                                    {variant.modifierDescription ? (
                                                        <div className="mt-1 text-[10px] text-[color:var(--wf-text-muted)]">
                                                            {variant.modifierDescription}
                                                        </div>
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
                                    <div className="flex items-center gap-1 pr-2">
                                        {archonKey ? (
                                            <button
                                                type="button"
                                                aria-pressed={archonDone}
                                                aria-label={archonDone ? "Mark Archon Hunt incomplete" : "Mark Archon Hunt completed"}
                                                onClick={() => setWorldStateActivityInstanceDone(archonKey, !archonDone)}
                                                className={`ml-2 flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border text-xs transition-colors ${
                                                    archonDone
                                                        ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text-strong)]"
                                                }`}
                                            >
                                                ✓
                                            </button>
                                        ) : null}
                                        <button
                                            type="button"
                                            aria-expanded={Boolean(expanded.archon)}
                                            onClick={() => toggleSection("archon")}
                                            className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-xs transition-colors hover:bg-[color:var(--wf-hover)]"
                                        >
                                            <span className="w-20 shrink-0 font-semibold text-[color:var(--wf-text-dim)]">
                                                Archon Hunt
                                            </span>
                                            <span className="flex min-w-0 flex-1 items-center gap-2">
                                                <span className={`truncate font-semibold ${archonDone ? "text-[color:var(--wf-text-dim)] line-through" : "text-[color:var(--wf-text-strong)]"}`}>
                                                    {archonHunt.boss}
                                                </span>
                                                {archonShard ? (
                                                    <span
                                                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border py-px pl-0.5 pr-2 text-[10px] font-semibold ${archonShard.className}`}
                                                    >
                                                        <CatalogThumb
                                                            catalogId={archonShard.catalogId}
                                                            name={archonShard.shardName}
                                                            size="xs"
                                                            className="h-4 w-4 rounded-full border-0 bg-transparent"
                                                        />
                                                        {archonShard.label}
                                                    </span>
                                                ) : null}
                                            </span>
                                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                                {fmtRemaining(archonHunt.expiry, now)}
                                            </span>
                                            <svg
                                                className={`h-3.5 w-3.5 shrink-0 text-[color:var(--wf-text-dim)] transition-transform ${expanded.archon ? "rotate-180" : ""}`}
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
                                        </button>
                                    </div>
                                    {expanded.archon ? (
                                        <div className="space-y-1.5 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5">
                                            <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                <strong className="text-[color:var(--wf-text-strong)]">What is this:</strong> Weekly 3-mission Narmer hunt ending in an Archon showdown for a guaranteed Archon Shard.{" "}
                                                <span className="text-[color:var(--wf-text-dim)]">Start: Navigation → Archon Hunt (requires Veilbreaker).</span>
                                            </div>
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
                                <div>
                                    <div className="flex items-center gap-1 pr-2">
                                        {arbKey ? (
                                            <button
                                                type="button"
                                                aria-pressed={arbDone}
                                                aria-label={arbDone ? "Mark Arbitration incomplete" : "Mark Arbitration completed"}
                                                onClick={() => setWorldStateActivityInstanceDone(arbKey, !arbDone)}
                                                className={`ml-2 flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border text-xs transition-colors ${
                                                    arbDone
                                                        ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text-strong)]"
                                                }`}
                                            >
                                                ✓
                                            </button>
                                        ) : null}
                                        <button
                                            type="button"
                                            aria-expanded={Boolean(expanded.arbitration)}
                                            onClick={() => toggleSection("arbitration")}
                                            className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-xs transition-colors hover:bg-[color:var(--wf-hover)]"
                                        >
                                            <span className="w-20 shrink-0 font-semibold text-[color:var(--wf-text-dim)]">
                                                Arbitration
                                            </span>
                                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                                <span className={`truncate font-semibold ${arbDone ? "text-[color:var(--wf-text-dim)] line-through" : "text-[color:var(--wf-text-strong)]"}`}>
                                                    {arbitration.node} · {arbitration.type}
                                                </span>
                                                {arbitration.isSteel ? (
                                                    <span className="shrink-0 rounded-full border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] px-1.5 py-px text-[10px] font-bold text-[color:var(--wf-danger)]">
                                                        SP
                                                    </span>
                                                ) : null}
                                            </div>
                                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                                {fmtRemaining(arbitration.expiry, now)}
                                            </span>
                                            <svg
                                                className={`h-3.5 w-3.5 shrink-0 text-[color:var(--wf-text-dim)] transition-transform ${expanded.arbitration ? "rotate-180" : ""}`}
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
                                        </button>
                                    </div>
                                    {expanded.arbitration ? (
                                        <div className="border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                            <div>
                                                <strong className="text-[color:var(--wf-text-strong)]">What is this:</strong> Hourly endless mission with no self-revives &amp; Shield Drones. Farm Vitus Essence for Galvanized Mods &amp; Kuva.
                                            </div>
                                            <div className="mt-1 text-[10px] text-[color:var(--wf-text-dim)]">
                                                Faction: {arbitration.enemy || "Mixed"}{arbitration.isSteel ? " · Steel Path variant" : ""} · Start: Complete all Star Chart nodes, then check Alerts tab.
                                            </div>
                                        </div>
                                    ) : null}
                                </div>
                            )}

                            {/* Archimedeas */}
                            {activeArchimedeas.map((arch) => {
                                const meta = getArchimedeaMeta(arch.tag);
                                const archKey = `archimedea:${meta.key}:${arch.endDate ?? ""}`;
                                const archDone = doneActivities.has(archKey);
                                const expandKey = `archimedea:${meta.key}:${arch.id || arch.endDate || ""}`;
                                const isOpen = Boolean(expanded[expandKey]);
                                const topModifiers = [
                                    ...(arch.personalModifiers ?? []),
                                    ...(arch.deviations ?? []),
                                    ...(arch.risks ?? []),
                                ];
                                return (
                                    <div key={`${meta.key}:${arch.id || arch.endDate}`}>
                                        <div className="flex items-center gap-1 pr-2">
                                            <button
                                                type="button"
                                                aria-pressed={archDone}
                                                aria-label={archDone ? `Mark ${meta.title} incomplete` : `Mark ${meta.title} completed`}
                                                onClick={() => setWorldStateActivityInstanceDone(archKey, !archDone)}
                                                className={`ml-2 flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border text-xs transition-colors ${
                                                    archDone
                                                        ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text-strong)]"
                                                }`}
                                            >
                                                ✓
                                            </button>
                                            <button
                                                type="button"
                                                aria-expanded={isOpen}
                                                onClick={() => toggleSection(expandKey)}
                                                className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-xs transition-colors hover:bg-[color:var(--wf-hover)]"
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className={`font-semibold ${archDone ? "text-[color:var(--wf-text-dim)] line-through" : "text-[color:var(--wf-text-strong)]"}`}>
                                                        {meta.title}
                                                    </div>
                                                    <div className="mt-0.5 truncate text-[11px] text-[color:var(--wf-text-muted)]">
                                                        {meta.hub} · {arch.variants.length} mission{arch.variants.length === 1 ? "" : "s"}
                                                    </div>
                                                </div>
                                                {arch.endDate ? (
                                                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                                        {fmtRemaining(arch.endDate, now)}
                                                    </span>
                                                ) : null}
                                                <svg
                                                    className={`h-3.5 w-3.5 shrink-0 text-[color:var(--wf-text-dim)] transition-transform ${isOpen ? "rotate-180" : ""}`}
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
                                            </button>
                                        </div>

                                        {isOpen ? (
                                            <div className="space-y-2 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5">
                                                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-2 text-[11px] leading-relaxed text-[color:var(--wf-text-muted)]">
                                                    <div>
                                                        <strong className="text-[color:var(--wf-text-strong)]">What is this:</strong> {meta.summary}
                                                    </div>
                                                    <div className="mt-1 text-[10px] text-[color:var(--wf-text-dim)]">
                                                        Where to start: {meta.unlockHint}
                                                    </div>
                                                </div>

                                                {arch.variants.length > 0 ? (
                                                    <div className="space-y-1.5">
                                                        {arch.variants.map((v, idx) => (
                                                            <div
                                                                key={`${v.node}-${idx}`}
                                                                className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-2 text-[11px]"
                                                            >
                                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                                    <div className="min-w-0">
                                                                        <span className="font-mono text-[color:var(--wf-text-dim)]">{idx + 1}.</span>{" "}
                                                                        <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                                            {v.type}
                                                                        </span>
                                                                        <span className="text-[color:var(--wf-text-muted)]">
                                                                            {v.node ? ` · ${v.node}` : ""}
                                                                            {v.faction ? ` · ${v.faction}` : ""}
                                                                        </span>
                                                                    </div>
                                                                    {v.modifier ? (
                                                                        <span className="rounded-full border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-2 py-px text-[10px] font-medium text-[color:var(--wf-warning)]">
                                                                            {v.modifier}
                                                                        </span>
                                                                    ) : null}
                                                                </div>
                                                                {v.modifierDescription ? (
                                                                    <div className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-muted)]">
                                                                        {v.modifierDescription}
                                                                    </div>
                                                                ) : null}
                                                                {v.risks && v.risks.length > 0 ? (
                                                                    <div className="mt-1.5 space-y-1 border-t border-[color:var(--wf-border-subtle)] pt-1.5">
                                                                        {v.risks.map((risk, rIdx) => (
                                                                            <div key={rIdx} className="text-[10px] text-[color:var(--wf-text-muted)]">
                                                                                <span className="mr-1.5 inline-block rounded-full border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] px-1.5 py-px font-medium text-[color:var(--wf-danger)]">
                                                                                    {risk.tag}
                                                                                </span>
                                                                                {risk.description ? <span>{risk.description}</span> : null}
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                ) : null}
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : null}

                                                {topModifiers.length > 0 ? (
                                                    <div className="space-y-1">
                                                        <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                                            Weekly Modifiers
                                                        </div>
                                                        {topModifiers.map((mod, mIdx) => (
                                                            <div key={mIdx} className="text-[10px] text-[color:var(--wf-text-muted)]">
                                                                <span className="mr-1.5 inline-block rounded-full border border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] px-1.5 py-px font-medium text-[color:var(--wf-info)]">
                                                                    {mod.tag}
                                                                </span>
                                                                {mod.description ? <span>{mod.description}</span> : null}
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : null}
                                            </div>
                                        ) : null}
                                    </div>
                                );
                            })}

                            {/* Teshin (Steel Path) */}
                            {steelPath?.currentReward && (
                                <div>
                                    <button
                                        type="button"
                                        aria-expanded={Boolean(expanded.steelPath)}
                                        onClick={() => toggleSection("steelPath")}
                                        className="flex min-h-[44px] w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition-colors hover:bg-[color:var(--wf-hover)]"
                                    >
                                        <span className="w-24 shrink-0 font-semibold text-[color:var(--wf-text-dim)]">
                                            Teshin (SP)
                                        </span>
                                        {(() => {
                                            const thumb = resolveLiveRewardThumb(steelPath.currentReward.name);
                                            return thumb ? (
                                                <CatalogThumb
                                                    catalogId={thumb.catalogId}
                                                    name={thumb.name}
                                                    size="xs"
                                                />
                                            ) : null;
                                        })()}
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
                                        <svg
                                            className={`h-3.5 w-3.5 shrink-0 text-[color:var(--wf-text-dim)] transition-transform ${expanded.steelPath ? "rotate-180" : ""}`}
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
                                    </button>
                                    {expanded.steelPath ? (
                                        <div className="border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                            <div>
                                                <strong className="text-[color:var(--wf-text-strong)]">What is this:</strong> Weekly Steel Path Honors offering from Teshin (8-week rotation including Umbra Forma Blueprint &amp; 30k Endo).
                                            </div>
                                            <div className="mt-1 text-[10px] text-[color:var(--wf-text-dim)]">
                                                Start: Visit Teshin in any Relay (Conclave room) after unlocking Steel Path.
                                            </div>
                                        </div>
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
                                        className="flex min-h-[44px] w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition-colors hover:bg-[color:var(--wf-hover)]"
                                    >
                                        <span className="w-24 shrink-0 font-semibold text-[color:var(--wf-text-dim)]">
                                            Duviri Circuit
                                        </span>
                                        {(() => {
                                            const leadChoice = data.circuit.normalChoices[0]
                                                ?? (data.circuit.hardChoices[0] ? getCircuitIncarnonName(data.circuit.hardChoices[0]) : "");
                                            return leadChoice ? (
                                                <CatalogThumb name={leadChoice} entityKind="item" size="xs" />
                                            ) : null;
                                        })()}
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
                                        <svg
                                            className={`h-3.5 w-3.5 shrink-0 text-[color:var(--wf-text-dim)] transition-transform ${expanded.circuit ? "rotate-180" : ""}`}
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
                                    </button>
                                    {expanded.circuit ? (
                                        <div className="space-y-2 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5">
                                            <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                <strong className="text-[color:var(--wf-text-strong)]">What is this:</strong> Weekly endless reward track in Duviri. Pick 1 Warframe path on Normal or 2 Incarnon Genesis Adapters on Steel Path.{" "}
                                                <span className="text-[color:var(--wf-text-dim)]">Start: Star Chart → Duviri → The Circuit (after The Duviri Paradox).</span>
                                            </div>
                                            {data.circuit.normalChoices.length > 0 ? (
                                                <div>
                                                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                                        Normal — Warframes
                                                    </div>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {data.circuit.normalChoices.map((name) => (
                                                            <span
                                                                key={name}
                                                                className="inline-flex items-center gap-1 rounded-full border border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] py-0.5 pl-0.5 pr-2 text-[10px] font-medium text-[color:var(--wf-info)]"
                                                            >
                                                                <CatalogThumb name={name} entityKind="item" size="xs" />
                                                                <span>{name}</span>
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
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {data.circuit.hardChoices.map((name) => (
                                                            <span
                                                                key={name}
                                                                className="inline-flex items-center gap-1 rounded-full border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] py-0.5 pl-0.5 pr-2 text-[10px] font-medium text-[color:var(--wf-danger)]"
                                                            >
                                                                <CatalogThumb
                                                                    name={getCircuitIncarnonName(name)}
                                                                    entityKind="item"
                                                                    size="xs"
                                                                />
                                                                <span>{name}</span>
                                                            </span>
                                                        ))}
                                                    </div>
                                                </div>
                                            ) : null}
                                        </div>
                                    ) : null}
                                </div>
                            )}

                            {descendiaRotation && (
                                <div className="flex items-center gap-2 px-3 py-2">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                The Descendia
                                            </span>
                                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                                {descendiaRotation.isComplete21FloorSet
                                                    ? "21 Infernums"
                                                    : `${descendiaRotation.observedFloorCount}/${descendiaRotation.expectedFloorCount} Infernums`}
                                            </span>
                                            {descendiaSpoilerGated ? (
                                                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text-dim)]">
                                                    Requires The Old Peace
                                                </span>
                                            ) : (
                                                <>
                                                    <span
                                                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                                            descendiaNormalDone
                                                                ? "border-[color:var(--wf-success)]/55 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)]"
                                                        }`}
                                                    >
                                                        Normal {descendiaNormalDone ? "✓" : "Open"}
                                                    </span>
                                                    <span
                                                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                                            descendiaSpDone
                                                                ? "border-[color:var(--wf-success)]/55 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)]"
                                                        }`}
                                                    >
                                                        SP {descendiaSpDone ? "✓" : "Open"}
                                                    </span>
                                                </>
                                            )}
                                        </div>
                                        <div className="mt-0.5 truncate text-[11px] text-[color:var(--wf-text-muted)]">
                                            {descendiaSpoilerGated
                                                ? "Spoiler-protected weekly Dark Refractory rotation (or opt in via Mission Preview after The Teacher)."
                                                : "Checkpoints: Marie (Fl. 7) · Lyon (Fl. 14) · Roathe (Fl. 21)"}
                                        </div>
                                    </div>
                                    {descendiaRotation.expiry ? (
                                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                            {fmtRemaining(descendiaRotation.expiry, now)}
                                        </span>
                                    ) : null}
                                    <button
                                        type="button"
                                        onClick={openDescendiaWorkspace}
                                        className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                                    >
                                        Inspect →
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-4 text-xs text-[color:var(--wf-text-muted)]">
                            No active rotation intel right now. Open World State for fissures, bounties, and events.
                        </div>
                    )
                ) : activeTab === "alerts" ? (
                    <div className="max-h-[340px] space-y-2 overflow-y-auto pr-0.5">
                        {pendingAlertsAndEventsCount === 0 ? (
                            <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-5 text-center text-xs text-[color:var(--wf-text-muted)]">
                                {doneAlertRows.length > 0
                                    ? "All active Alerts and Events completed."
                                    : "No active Alerts or World Events right now."}
                            </div>
                        ) : (
                            <>
                                {pendingAlerts.map((alert) => {
                                    const key = alertCompletionKey(alert);
                                    const levelRange = formatAlertLevelRange(alert.minEnemyLevel, alert.maxEnemyLevel);
                                    const rewardText =
                                        alert.reward ||
                                        (alert.items.length > 0
                                            ? alert.items.join(" · ")
                                            : alert.credits > 0
                                              ? `${alert.credits.toLocaleString()} Credits`
                                              : "");
                                    const highlightTag = resolveRareHighlightTag([alert.reward, ...alert.items].filter(Boolean).join(" · "));
                                    const metaLine = [alert.node, alert.faction, levelRange].filter(Boolean).join(" · ");
                                    return (
                                        <div
                                            key={alert.id}
                                            className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 flex-1 space-y-1">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[color:var(--wf-text-dim)]">
                                                            ALERT
                                                        </span>
                                                        {highlightTag ? (
                                                            <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--wf-accent-gold)]">
                                                                {highlightTag}
                                                            </span>
                                                        ) : null}
                                                        <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                            {alert.missionType || alert.description || "Alert"}
                                                        </span>
                                                        {rewardText ? (() => {
                                                            const thumb = resolveLiveRewardThumb(alert.items[0] || rewardText);
                                                            return (
                                                                <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] py-0.5 pl-0.5 pr-2 text-[10px] font-semibold text-[color:var(--wf-accent-gold)]">
                                                                    {thumb ? (
                                                                        <CatalogThumb catalogId={thumb.catalogId} name={thumb.name} size="xs" />
                                                                    ) : null}
                                                                    <span className="truncate">{rewardText}</span>
                                                                </span>
                                                            );
                                                        })() : null}
                                                    </div>
                                                    {metaLine ? (
                                                        <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                            {metaLine} · <span className="font-mono tabular-nums">{fmtRemaining(alert.expiry, now)}</span>
                                                        </div>
                                                    ) : null}
                                                    {alert.description && alert.description !== alert.missionType ? (
                                                        <div className="text-[11px] text-[color:var(--wf-text)]">
                                                            {alert.description}
                                                        </div>
                                                    ) : null}
                                                </div>
                                                {key ? (
                                                    <button
                                                        type="button"
                                                        aria-pressed={false}
                                                        aria-label={`Mark alert done: ${alert.node || alert.missionType}`}
                                                        onClick={() => setWorldStateActivityInstanceDone(key, true)}
                                                        className="min-h-[36px] shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-text-strong)]"
                                                    >
                                                        Done
                                                    </button>
                                                ) : null}
                                            </div>
                                        </div>
                                    );
                                })}

                                {pendingEvents.map((event) => {
                                    const key = eventCompletionKey(event);
                                    const rewardText = event.rewards
                                        .map((r) => r.asString || r.items.join(", "))
                                        .filter(Boolean)
                                        .join(" · ");
                                    const location = event.node ?? event.victimNode ?? "";
                                    return (
                                        <div
                                            key={event.id}
                                            className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 flex-1 space-y-1">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="rounded border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[color:var(--wf-info)]">
                                                            EVENT
                                                        </span>
                                                        <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                            {event.description || event.tooltip || "World Event"}
                                                        </span>
                                                        {rewardText ? (() => {
                                                            const primaryReward = event.rewards[0]?.items?.[0] || event.rewards[0]?.asString || rewardText;
                                                            const thumb = resolveLiveRewardThumb(primaryReward);
                                                            return (
                                                                <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] py-0.5 pl-0.5 pr-2 text-[10px] font-semibold text-[color:var(--wf-accent-gold)]">
                                                                    {thumb ? (
                                                                        <CatalogThumb catalogId={thumb.catalogId} name={thumb.name} size="xs" />
                                                                    ) : null}
                                                                    <span className="truncate">{rewardText}</span>
                                                                </span>
                                                            );
                                                        })() : null}
                                                    </div>
                                                    <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                        {[location, event.affiliatedWith, fmtRemaining(event.expiry, now)]
                                                            .filter(Boolean)
                                                            .join(" · ")}
                                                    </div>
                                                    {event.tooltip && event.tooltip !== event.description ? (
                                                        <div className="text-[11px] text-[color:var(--wf-text)]">
                                                            {event.tooltip}
                                                        </div>
                                                    ) : null}
                                                </div>
                                                {key ? (
                                                    <button
                                                        type="button"
                                                        aria-pressed={false}
                                                        aria-label={`Mark event done: ${event.description}`}
                                                        onClick={() => toggleEventDone(key)}
                                                        className="min-h-[36px] shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-text-strong)]"
                                                    >
                                                        Done
                                                    </button>
                                                ) : null}
                                            </div>
                                        </div>
                                    );
                                })}
                            </>
                        )}

                        <CompletedActivityDrawer
                            rows={doneAlertRows}
                            expanded={completedOpenByTab.alerts}
                            onToggle={() => toggleCompletedDrawer("alerts")}
                        />
                    </div>
                ) : activeTab === "invasions" ? (
                    <div className="max-h-[340px] space-y-2 overflow-y-auto pr-0.5">
                        {pendingInvasions.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-5 text-center text-xs text-[color:var(--wf-text-muted)]">
                                {doneInvasionRows.length > 0
                                    ? "All active Invasions completed."
                                    : isColdOfficialFallback
                                      ? "Invasions are unavailable while the community feed is down."
                                      : "No active Invasions right now."}
                            </div>
                        ) : (
                            pendingInvasions.map(({ inv, highlightTag, pct }) => {
                                const attackerReward = inv.attackerReward?.asString ?? "";
                                const defenderReward = inv.defenderReward?.asString ?? "";
                                return (
                                    <div
                                        key={inv.id}
                                        className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {highlightTag ? (
                                                        <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--wf-accent-gold)]">
                                                            {highlightTag}
                                                        </span>
                                                    ) : null}
                                                    <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                        {inv.displayLabel || inv.node}
                                                    </span>
                                                </div>
                                                <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                    {inv.desc ? `${inv.desc} · ` : ""}
                                                    {inv.attackingFaction} vs {inv.defendingFaction} ·{" "}
                                                    <span className="font-mono tabular-nums">{pct.toFixed(0)}%</span>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                aria-pressed={false}
                                                aria-label={`Mark invasion done: ${inv.node}`}
                                                onClick={() => toggleInvasionDone(inv.id)}
                                                className="min-h-[36px] shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-text-strong)]"
                                            >
                                                Done
                                            </button>
                                        </div>

                                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]">
                                            <div
                                                className="h-full rounded-full bg-[color:var(--wf-accent-gold)]"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>

                                        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                                            <InvasionSideRewards
                                                attacker={inv.attackingFaction}
                                                defender={inv.defendingFaction}
                                                attackerReward={attackerReward}
                                                defenderReward={defenderReward}
                                                attackerRewardData={inv.attackerReward}
                                                defenderRewardData={inv.defenderReward}
                                                vsInfestation={inv.vsInfestation}
                                                marketPrices={invasionMarketPrices}
                                                inventory={inventory}
                                                mastery={mastery}
                                                resolveFallbackThumb={resolveLiveRewardThumb}
                                                surfaceClassName="bg-[color:var(--wf-surface-1)]"
                                            />
                                        </div>
                                    </div>
                                );
                            })
                        )}

                        <CompletedActivityDrawer
                            rows={doneInvasionRows}
                            expanded={completedOpenByTab.invasions}
                            onToggle={() => toggleCompletedDrawer("invasions")}
                        />
                    </div>
                ) : (
                    <div className="max-h-[340px] space-y-2 overflow-y-auto pr-0.5">
                        {pendingNightwave.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-5 text-center text-xs text-[color:var(--wf-text-muted)]">
                                {doneNightwaveRows.length > 0
                                    ? "All active Nightwave acts completed."
                                    : isColdOfficialFallback
                                      ? "Nightwave is unavailable while the community feed is down."
                                      : "No active Nightwave acts right now."}
                            </div>
                        ) : (
                            pendingNightwave.map((act) => {
                                const tierBadge = act.isElite ? "ELITE" : act.isDaily ? "DAILY" : "WEEKLY";
                                return (
                                    <div
                                        key={act.id}
                                        className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1 space-y-1">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[color:var(--wf-accent-teal)]">
                                                        {tierBadge}
                                                    </span>
                                                    <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[color:var(--wf-accent-gold)]">
                                                        +{act.reputation.toLocaleString()} Standing
                                                    </span>
                                                    {act.expiry ? (
                                                        <span className="font-mono text-[10px] tabular-nums text-[color:var(--wf-text-dim)]">
                                                            {fmtRemaining(act.expiry, now)}
                                                        </span>
                                                    ) : null}
                                                </div>
                                                <div className="font-semibold text-[color:var(--wf-text-strong)]">
                                                    {act.title}
                                                </div>
                                                <p className="text-[11px] leading-relaxed text-[color:var(--wf-text)]">
                                                    {act.desc}
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                aria-pressed={false}
                                                aria-label={`Mark Nightwave act done: ${act.title}`}
                                                onClick={() => toggleNightwaveDone(act.id)}
                                                className="min-h-[36px] shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-text-strong)]"
                                            >
                                                Done
                                            </button>
                                        </div>
                                    </div>
                                );
                            })
                        )}

                        <CompletedActivityDrawer
                            rows={doneNightwaveRows}
                            expanded={completedOpenByTab.nightwave}
                            onToggle={() => toggleCompletedDrawer("nightwave")}
                        />
                    </div>
                )}
            </div>

            {pendingOpportunities.length > 0 ? (
                <div className="rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] p-3">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[color:var(--wf-accent-text)]">
                            {pendingOpportunities.length} live{" "}
                            {pendingOpportunities.length === 1 ? "mission matches" : "missions match"} your goals
                        </span>
                        <button
                            type="button"
                            onClick={() => data.navigateTo("world_state")}
                            className="inline-flex min-h-[40px] shrink-0 items-center rounded-lg px-2 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:underline"
                        >
                            View all →
                        </button>
                    </div>
                    <div className="mt-1.5 space-y-1">
                        {pendingOpportunities.slice(0, 2).map((opp) => (
                            <button
                                key={opp.id}
                                type="button"
                                disabled={opp.accessState === "locked"}
                                onClick={() => data.navigateTo(opp.targetPage)}
                                className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-left text-xs transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] disabled:opacity-55"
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
