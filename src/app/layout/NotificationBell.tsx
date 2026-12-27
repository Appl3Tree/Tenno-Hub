import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import {
    CompletedActivityDrawer,
    type CompletedDrawerRow,
} from "../../components/worldState/CompletedActivityDrawer";
import { InvasionSideRewards } from "../../components/worldState/InvasionRewardDisplay";
import { fmtMs, getNextResets } from "../../components/resetTracker/resetTrackerTime";
import type {
    buildLiveOpportunities as BuildLiveOpportunitiesFn,
    LiveOpportunity,
} from "../../domain/logic/liveOpportunities";
import type { PageKey, UserGoalV1, WorldStateCategoryKey } from "../../domain/models/userState";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { useEffectivePlayerProgress } from "../../lib/useEffectivePlayerProgress";
import { useVisibleWorldActivitySummary } from "../../lib/useVisibleWorldActivitySummary";
import { useWorldStateNow, useWorldStateSnapshot } from "../../lib/useWorldStateData";
import { fetchWorldState, getCurrentOrNextVoidTrader, getWorldStateFeedStatus, isWorldStateEntryActive } from "../../lib/worldStateCache";
import { useInvasionMarketPrices } from "../../lib/warframeMarket";
import { setPendingWorldStateTarget, type WorldStateTabId } from "../../lib/worldStateNavigation";
import { useTrackerStore } from "../../store/store";
import { hasOpenAccessibleDialogs } from "../../ui/hooks/useAccessibleDialog";
import {
    buildLiveBellSummary,
    formatBellExpiry,
    getBellBadgeCount,
    type BellFactionTone,
    type BellGoalSignal,
} from "./liveBellSummary";

type BellTabId = "urgent" | "alerts" | "invasions" | "nightwave";

const EMPTY_WORLD_STATE_IDS: string[] = [];
const EMPTY_GOALS: never[] = [];
const EMPTY_COMPLETED_MAP: Record<string, boolean> = {};

const BELL_TONE_CLASS: Record<BellFactionTone, string> = {
    grineer: "text-[color:var(--wf-danger)]",
    corpus: "text-[color:var(--wf-info)]",
    infested: "text-[color:var(--wf-success)]",
    orokin: "text-[color:var(--wf-accent-gold)]",
    tenno: "text-[color:var(--wf-accent-teal)]",
    neutral: "text-[color:var(--wf-text-muted)]",
};

function resolveBellRewardThumb(rawLabel: string): { name: string; catalogId?: string } | null {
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


function resolveGoalSignalThumb(
    signal: BellGoalSignal,
    goals: ReadonlyArray<UserGoalV1>,
): { name: string; catalogId?: string } {
    if (signal.id.startsWith("varzia:/Lotus/")) {
        const path = signal.id.slice("varzia:".length);
        const titleItem = signal.title.split("·").slice(1).join("·").trim() || signal.title;
        return { catalogId: path, name: titleItem };
    }

    if (signal.category === "fissure") {
        const eraMatch = /\b(lith|meso|neo|axi|requiem|vanguard|omnia)\b/i.exec(signal.title);
        const era = eraMatch?.[1]?.toLowerCase() ?? "lith";
        const capEra = era.charAt(0).toUpperCase() + era.slice(1);
        return {
            catalogId: `data:relic/${era}`,
            name: `${capEra} Relic`,
        };
    }

    const reasonTail = signal.reason.includes("·")
        ? signal.reason.split("·").pop()?.trim() ?? ""
        : "";
    const titleTail = signal.title.includes("·")
        ? signal.title.split("·").pop()?.trim() ?? ""
        : "";
    const candidate = reasonTail || titleTail || signal.title;
    const resolved = resolveBellRewardThumb(candidate);
    if (resolved) {
        const lowerCand = resolved.name.toLowerCase();
        const matchingGoal = goals.find(
            (goal) =>
                goal.isActive !== false &&
                goal.catalogId &&
                goal.catalogId.toLowerCase().includes(lowerCand.replace(/\s+/g, "")),
        );
        return {
            catalogId: resolved.catalogId ?? matchingGoal?.catalogId,
            name: resolved.name,
        };
    }
    return { name: signal.title };
}


export default function NotificationBell({ onNavigatePage }: { onNavigatePage: (page: PageKey) => void }) {
    const [open, setOpen] = useState(false);
    const [bellWarmed, setBellWarmed] = useState(false);
    const [activeTab, setActiveTab] = useState<BellTabId>("urgent");
    const [completedOpenByTab, setCompletedOpenByTab] = useState<Record<BellTabId, boolean>>({
        urgent: false,
        alerts: false,
        invasions: false,
        nightwave: false,
    });
    const [rightOffsetPx, setRightOffsetPx] = useState(0);

    const snapshot = useWorldStateSnapshot();
    const { data, isLoading, isRefreshing, error } = snapshot;
    const loading = isLoading || isRefreshing;
    const now = useWorldStateNow(open ? 1000 : 30_000);
    const feedStatus = open ? getWorldStateFeedStatus(data, error, now) : null;
    const bellRef = useRef<HTMLDivElement>(null);
    const bellButtonRef = useRef<HTMLButtonElement>(null);
    const { spoilerProtection } = useFarmingPlannerPreferences();

    const {
        doneInvasions,
        doneNightwaveChallenges,
        doneEventInstances,
        doneActivityInstances,
        hiddenWorldStateCategories,
        goals,
        inventory,
        mastery,
        nodeCompleted,
        masteryRank,
    } = useTrackerStore(
        useShallow((s) => ({
            doneInvasions: s.state.worldState?.doneInvasions ?? EMPTY_WORLD_STATE_IDS,
            doneNightwaveChallenges: s.state.worldState?.doneNightwaveChallenges ?? EMPTY_WORLD_STATE_IDS,
            doneEventInstances: s.state.worldState?.doneEventInstances ?? EMPTY_WORLD_STATE_IDS,
            doneActivityInstances: s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_WORLD_STATE_IDS,
            hiddenWorldStateCategories: s.state.ui.hiddenWorldStateCategories ?? EMPTY_WORLD_STATE_IDS,
            goals: s.state.goals ?? EMPTY_GOALS,
            inventory: s.state.inventory,
            mastery: s.state.mastery,
            nodeCompleted: s.state.missions?.nodeCompleted ?? EMPTY_COMPLETED_MAP,
            masteryRank: s.state.player?.masteryRank ?? null,
        })),
    );

    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);
    const toggleInvasionDone = useTrackerStore((s) => s.toggleInvasionDone);
    const toggleNightwaveChallengeDone = useTrackerStore((s) => s.toggleNightwaveChallengeDone);
    const toggleEventInstanceDone = useTrackerStore((s) => s.toggleEventInstanceDone);

    const completedPrereqs = useEffectivePlayerProgress();
    const activitySummary = useVisibleWorldActivitySummary(data, now);
    const invasionMarketPrices = useInvasionMarketPrices(open || bellWarmed);
    const isHidden = (category: string) =>
        hiddenWorldStateCategories.includes(category as WorldStateCategoryKey);
    const baroWindow = data ? getCurrentOrNextVoidTrader(data.voidTraders, now) : null;
    const baro = baroWindow?.trader ?? data?.voidTrader ?? null;
    const baroActive = baroWindow ? baroWindow.active : Boolean(baro && isWorldStateEntryActive(baro, now));
    const showBaroInUrgent = Boolean(!data?.officialFallback && baro && !isHidden("baro") && baroActive);
    const baroMs = baro ? new Date(baro.activation).getTime() - now : 0;

    const [liveOppModule, setLiveOppModule] = useState<{ buildLiveOpportunities: typeof BuildLiveOpportunitiesFn } | null>(null);

    useEffect(() => {
        if (liveOppModule) return;
        if (!open && !bellWarmed) return;
        let cancelled = false;
        void import("../../domain/logic/liveOpportunities")
            .then((mod) => {
                if (!cancelled) setLiveOppModule(mod);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [bellWarmed, liveOppModule, open]);

    const opportunities = useMemo<LiveOpportunity[]>(() => {
        if (!data || !liveOppModule) return [];
        const hidden = new Set(hiddenWorldStateCategories);
        return liveOppModule.buildLiveOpportunities({
            snapshot,
            now,
            goals,
            inventory,
            completedPrereqs,
            starChartCompletedNodes: nodeCompleted,
            spoilerProtectionEnabled: spoilerProtection,
            masteryRank,
        }).filter((opp) => {
            if (opp.id.startsWith("alert:") && hidden.has("alerts")) return false;
            if (opp.id.startsWith("event:") && hidden.has("events")) return false;
            if (opp.id.startsWith("invasion:") && hidden.has("invasions")) return false;
            if (opp.id.startsWith("baro:") && hidden.has("baro")) return false;
            if (opp.id.startsWith("varzia:") && hidden.has("varzia")) return false;
            return true;
        });
    }, [completedPrereqs, data, goals, hiddenWorldStateCategories, inventory, liveOppModule, masteryRank, nodeCompleted, now, snapshot, spoilerProtection]);

    const summary = useMemo(
        () =>
            buildLiveBellSummary({
                invasions: activitySummary.invasions,
                alerts: activitySummary.alerts,
                events: activitySummary.events,
                nightwave: activitySummary.nightwave,
                opportunities,
                inventory,
                mastery,
                now,
                doneInvasions: new Set(doneInvasions),
                doneAlerts: new Set(doneActivityInstances),
                doneEvents: new Set(doneEventInstances),
                doneNightwave: new Set(doneNightwaveChallenges),
            }),
        [
            activitySummary.alerts,
            activitySummary.events,
            activitySummary.invasions,
            activitySummary.nightwave,
            doneActivityInstances,
            doneEventInstances,
            doneInvasions,
            doneNightwaveChallenges,
            inventory,
            mastery,
            now,
            opportunities,
        ],
    );

    const pendingUrgentRewards = useMemo(
        () => summary.urgentRewards.filter((item) => !item.isDone),
        [summary.urgentRewards],
    );
    const doneUrgentRewards = useMemo(
        () => summary.urgentRewards.filter((item) => item.isDone),
        [summary.urgentRewards],
    );
    const pendingUrgentEvents = useMemo(
        () => summary.urgentEvents.filter((item) => !item.isDone),
        [summary.urgentEvents],
    );
    const doneUrgentEvents = useMemo(
        () => summary.urgentEvents.filter((item) => item.isDone),
        [summary.urgentEvents],
    );

    const alertsAndEvents = useMemo(
        () => summary.activeItems.filter((item) => item.kind === "alert" || item.kind === "event"),
        [summary.activeItems],
    );
    const pendingAlertsAndEvents = useMemo(
        () => alertsAndEvents.filter((item) => !item.isDone),
        [alertsAndEvents],
    );
    const doneAlertsAndEvents = useMemo(
        () => alertsAndEvents.filter((item) => item.isDone),
        [alertsAndEvents],
    );

    const pendingInvasions = useMemo(
        () => summary.allInvasions.filter((inv) => !inv.isDone),
        [summary.allInvasions],
    );
    const doneInvasionsList = useMemo(
        () => summary.allInvasions.filter((inv) => inv.isDone),
        [summary.allInvasions],
    );

    const nightwaveItems = useMemo(
        () => summary.activeItems.filter((item) => item.kind === "nightwave"),
        [summary.activeItems],
    );
    const pendingNightwave = useMemo(
        () => nightwaveItems.filter((item) => !item.isDone),
        [nightwaveItems],
    );
    const doneNightwaveList = useMemo(
        () => nightwaveItems.filter((item) => item.isDone),
        [nightwaveItems],
    );

    const urgentPendingCount = getBellBadgeCount(summary, {
        baroActive: showBaroInUrgent,
    });
    const badgeCount = urgentPendingCount;

    const dailyResetCountdown = useMemo(
        () => fmtMs(getNextResets(new Date(now)).primary_daily.getTime() - now),
        [now],
    );

    const doneUrgentRows = useMemo<CompletedDrawerRow[]>(
        () => [
            ...doneUrgentRewards.map((item) => ({
                key: item.invasionId,
                label: `${item.highlightTag} · ${item.rewardSummary}`,
                meta: item.node,
                undoAriaLabel: `Mark ${item.kind} not done: ${item.node}`,
                onUndo: () => {
                    if (item.kind === "alert") {
                        if (item.completionKey) setWorldStateActivityInstanceDone(item.completionKey, false);
                    } else {
                        toggleInvasionDone(item.invasionId);
                    }
                },
            })),
            ...doneUrgentEvents.map((ev) => ({
                key: `event:${ev.id}`,
                label: ev.label,
                meta: formatBellExpiry(ev.expiry, now),
                undoAriaLabel: `Mark event not done: ${ev.label}`,
                onUndo: () => {
                    if (ev.completionKey) toggleEventInstanceDone(ev.completionKey);
                },
            })),
        ],
        [doneUrgentEvents, doneUrgentRewards, now, setWorldStateActivityInstanceDone, toggleEventInstanceDone, toggleInvasionDone],
    );

    const doneAlertRows = useMemo<CompletedDrawerRow[]>(
        () =>
            doneAlertsAndEvents.map((item) => ({
                key: `${item.kind}:${item.id}`,
                label: item.kind === "alert" ? (item.reward || item.missionType || item.label) : item.label,
                meta: item.node || formatBellExpiry(item.expiry, now),
                undoAriaLabel: `Mark as not done: ${item.label}`,
                onUndo: () => {
                    if (!item.completionKey) return;
                    if (item.kind === "event") {
                        toggleEventInstanceDone(item.completionKey);
                    } else {
                        setWorldStateActivityInstanceDone(item.completionKey, false);
                    }
                },
            })),
        [doneAlertsAndEvents, now, setWorldStateActivityInstanceDone, toggleEventInstanceDone],
    );

    const doneInvasionRows = useMemo<CompletedDrawerRow[]>(
        () =>
            doneInvasionsList.map((inv) => ({
                key: inv.invasionId,
                label: inv.node,
                meta: `${inv.completion.toFixed(0)}%`,
                undoAriaLabel: `Mark invasion not done: ${inv.node}`,
                onUndo: () => toggleInvasionDone(inv.invasionId),
            })),
        [doneInvasionsList, toggleInvasionDone],
    );

    const doneNightwaveRows = useMemo<CompletedDrawerRow[]>(
        () =>
            doneNightwaveList.map((act) => ({
                key: act.id,
                label: act.label,
                meta: typeof act.reputation === "number" ? `+${act.reputation.toLocaleString()}` : undefined,
                undoAriaLabel: `Mark as not done: ${act.label}`,
                onUndo: () => toggleNightwaveChallengeDone(act.id),
            })),
        [doneNightwaveList, toggleNightwaveChallengeDone],
    );

    useEffect(() => {
        if (!open) return;
        function onOutsideClick(event: MouseEvent) {
            if (bellRef.current && !bellRef.current.contains(event.target as Node)) setOpen(false);
        }
        function onEscape(event: KeyboardEvent) {
            if (event.key !== "Escape" || event.defaultPrevented || hasOpenAccessibleDialogs()) return;
            event.preventDefault();
            setOpen(false);
            bellButtonRef.current?.focus();
        }
        document.addEventListener("mousedown", onOutsideClick);
        document.addEventListener("keydown", onEscape);
        return () => {
            document.removeEventListener("mousedown", onOutsideClick);
            document.removeEventListener("keydown", onEscape);
        };
    }, [open]);

    useLayoutEffect(() => {
        if (!open) return;
        function updateOffset() {
            const rect = bellRef.current?.getBoundingClientRect();
            if (!rect) return;
            const viewportWidth = window.innerWidth;
            const popoverWidth = Math.min(512, viewportWidth - 16);
            const margin = 8;
            const defaultLeft = rect.right - popoverWidth;
            if (defaultLeft < margin) {
                const maxRightShift = Math.max(0, viewportWidth - margin - rect.right);
                setRightOffsetPx(-Math.min(margin - defaultLeft, maxRightShift));
            } else {
                setRightOffsetPx(0);
            }
        }
        updateOffset();
        window.addEventListener("resize", updateOffset);
        return () => window.removeEventListener("resize", updateOffset);
    }, [open]);

    function openWorldState(tab: WorldStateTabId = "activities", anchor?: string) {
        setPendingWorldStateTarget({ tab, anchor });
        setOpen(false);
        onNavigatePage("world_state");
    }

    function toggleCompletedDrawer(tabId: BellTabId) {
        setCompletedOpenByTab((prev) => ({ ...prev, [tabId]: !prev[tabId] }));
    }

    const tabs: Array<{ id: BellTabId; label: string; count: number }> = [
        { id: "urgent", label: "Urgent", count: urgentPendingCount },
        { id: "alerts", label: "Alerts", count: pendingAlertsAndEvents.length },
        { id: "invasions", label: "Invasions", count: pendingInvasions.length },
        { id: "nightwave", label: "Nightwave", count: pendingNightwave.length },
    ];

    return (
        <div className="relative" ref={bellRef}>
            <button
                ref={bellButtonRef}
                type="button"
                onPointerEnter={() => setBellWarmed(true)}
                onFocus={() => setBellWarmed(true)}
                onClick={() => setOpen((value) => !value)}
                className={`relative flex h-10 w-10 items-center justify-center rounded-lg border transition-colors ${
                    open
                        ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-selection)] text-[color:var(--wf-text-strong)]"
                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                }`}
                aria-label={
                    badgeCount > 0
                        ? `Live events and urgent alerts (${badgeCount})`
                        : "Live events and urgent alerts"
                }
                aria-expanded={open}
                aria-controls="world-events-popover"
            >
                <svg
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
                {badgeCount > 0 && (
                    <span className="absolute right-0.5 top-0.5 min-w-3.5 rounded-full bg-[color:var(--wf-accent-gold)] px-1 text-center font-mono text-[9px] font-bold leading-3.5 tabular-nums text-[color:var(--wf-bg-app)] ring-2 ring-[color:var(--wf-bg-topbar)]">
                        {badgeCount > 9 ? "9+" : badgeCount}
                    </span>
                )}
            </button>

            {open && (
                <div
                    id="world-events-popover"
                    role="dialog"
                    aria-label="Live events and urgent alerts"
                    style={{ right: `${rightOffsetPx}px` }}
                    className="wf-popover absolute top-full z-50 mt-1.5 flex max-h-[82vh] w-[min(32rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-xl border"
                >
                    {/* Header */}
                    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] px-4 py-3">
                        <div className="min-w-0">
                            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                Live events &amp; urgent alerts
                            </div>
                            {feedStatus && (
                                <div role="status" className="mt-1 text-[11px] text-[color:var(--wf-text-muted)]">
                                    <p className="font-semibold text-[color:var(--wf-text-strong)]">{feedStatus.label}</p>
                                    <p>{feedStatus.detail}</p>
                                </div>
                            )}
                            {(feedStatus?.kind === "degraded" || feedStatus?.kind === "official" || feedStatus?.kind === "stale") && (
                                <button
                                    type="button"
                                    onClick={() => { void fetchWorldState(true).catch(() => {}); }}
                                    disabled={loading}
                                    className="mt-1 min-h-6 min-w-6 rounded px-1.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-50"
                                >
                                    {loading ? "Refreshing…" : "Refresh World State"}
                                </button>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            {loading && (
                                <svg
                                    className="h-3.5 w-3.5 animate-spin text-[color:var(--wf-text-dim)]"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    aria-label="Refreshing"
                                >
                                    <path d="M12 3a9 9 0 1 0 8.5 6" />
                                </svg>
                            )}
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                aria-label="Close live alerts"
                                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-xs text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                            >
                                ✕
                            </button>
                        </div>
                    </div>

                    {data && <div
                        role="tablist"
                        aria-label="Live alert categories"
                        className="grid shrink-0 grid-cols-2 gap-1 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-1.5 sm:grid-cols-4"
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
                                    <span className="shrink-0 rounded-full bg-[color:var(--wf-surface-1)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[color:var(--wf-text-dim)]">
                                        {tab.count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>}

                    {data && <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
                        {activeTab === "urgent" && (
                            <div className="space-y-2.5">
                                {pendingUrgentRewards.length > 0 && (
                                    <section
                                        className="space-y-2 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] p-3"
                                        aria-labelledby="bell-urgent-title"
                                    >
                                        <div
                                            id="bell-urgent-title"
                                            className="text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--wf-accent-text)]"
                                        >
                                            Rare rewards &amp; unowned weapon parts
                                        </div>
                                        <div className="space-y-2">
                                            {pendingUrgentRewards.map((item) => (
                                                <div
                                                    key={item.invasionId}
                                                    className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2.5"
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0 flex-1 space-y-1">
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--wf-accent-gold)]">
                                                                    {item.highlightTag}
                                                                </span>
                                                                {item.kind === "alert" && (() => {
                                                                    const thumb = resolveBellRewardThumb(item.rewardSummary);
                                                                    return thumb ? (
                                                                        <CatalogThumb catalogId={thumb.catalogId} name={thumb.name} size="xs" />
                                                                    ) : null;
                                                                })()}
                                                                <span className="min-w-0 text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                                    {item.rewardSummary}
                                                                </span>
                                                            </div>
                                                            <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                                {item.displayLabel} ·{" "}
                                                                <span className={BELL_TONE_CLASS[item.attackerTone]}>
                                                                    {item.attacker}
                                                                </span>
                                                                {item.defender ? (
                                                                    <>
                                                                        {" "}vs{" "}
                                                                        <span className={BELL_TONE_CLASS[item.defenderTone]}>
                                                                            {item.defender}
                                                                        </span>
                                                                    </>
                                                                ) : null}
                                                                {item.kind === "invasion" && (
                                                                    <>
                                                                        {" · "}
                                                                        <span className="font-mono tabular-nums text-[color:var(--wf-text-dim)]">
                                                                            {item.completion.toFixed(0)}%
                                                                        </span>
                                                                    </>
                                                                )}
                                                            </div>
                                                            {item.kind === "invasion" && (
                                                                <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px]">
                                                                    <InvasionSideRewards
                                                                        attacker={item.attacker}
                                                                        defender={item.defender}
                                                                        attackerReward={item.attackerReward}
                                                                        defenderReward={item.defenderReward}
                                                                        attackerRewardData={item.attackerRewardData}
                                                                        defenderRewardData={item.defenderRewardData}
                                                                        vsInfestation={item.vsInfestation}
                                                                        marketPrices={invasionMarketPrices}
                                                                        inventory={inventory}
                                                                        mastery={mastery}
                                                                        resolveFallbackThumb={resolveBellRewardThumb}
                                                                    />
                                                                </div>
                                                            )}
                                                        </div>
                                                        <button
                                                            type="button"
                                                            disabled={item.kind === "alert" && !item.completionKey}
                                                            onClick={() => {
                                                                if (item.kind === "alert") {
                                                                    if (item.completionKey) setWorldStateActivityInstanceDone(item.completionKey, true);
                                                                } else {
                                                                    toggleInvasionDone(item.invasionId);
                                                                }
                                                            }}
                                                            aria-pressed={false}
                                                            aria-label={`Mark ${item.kind} done: ${item.node}`}
                                                            className="min-h-[36px] shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-text-strong)] disabled:opacity-40"
                                                        >
                                                            Done
                                                        </button>
                                                    </div>
                                                    {item.kind === "invasion" && (
                                                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]">
                                                            <div
                                                                className="h-full rounded-full bg-[color:var(--wf-accent-gold)]"
                                                                style={{ width: `${item.completion}%` }}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </section>
                                )}

                                {pendingUrgentEvents.length > 0 && (
                                    <section
                                        className="space-y-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3"
                                        aria-labelledby="bell-urgent-events-title"
                                    >
                                        <div
                                            id="bell-urgent-events-title"
                                            className="text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--wf-accent-gold)]"
                                        >
                                            Limited-time events
                                        </div>
                                        <div className="space-y-2">
                                            {pendingUrgentEvents.map((ev) => {
                                                const metaLine = [ev.node, ev.faction].filter(Boolean).join(" · ");
                                                return (
                                                    <div
                                                        key={ev.id}
                                                        className="flex items-start justify-between gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2.5 text-xs"
                                                    >
                                                        <div className="min-w-0 flex-1 space-y-1">
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <span className="rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[color:var(--wf-accent-gold)]">
                                                                    EVENT
                                                                </span>
                                                                <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                                    {ev.label}
                                                                </span>
                                                                {ev.reward && (() => {
                                                                    const thumb = resolveBellRewardThumb(ev.reward);
                                                                    return (
                                                                        <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] py-0.5 pl-0.5 pr-2 text-[10px] font-semibold text-[color:var(--wf-accent-gold)]">
                                                                            {thumb ? (
                                                                                <CatalogThumb catalogId={thumb.catalogId} name={thumb.name} size="xs" />
                                                                            ) : null}
                                                                            <span className="truncate">{ev.reward}</span>
                                                                        </span>
                                                                    );
                                                                })()}
                                                            </div>
                                                            <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                                {metaLine ? `${metaLine} · ` : ""}
                                                                <span className="font-mono tabular-nums text-[color:var(--wf-text-dim)]">
                                                                    Ends in {formatBellExpiry(ev.expiry, now)}
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            disabled={!ev.completionKey}
                                                            onClick={() => {
                                                                if (ev.completionKey) toggleEventInstanceDone(ev.completionKey);
                                                            }}
                                                            aria-pressed={false}
                                                            aria-label={`Mark event done: ${ev.label}`}
                                                            className="min-h-[36px] shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-text-strong)] disabled:opacity-40"
                                                        >
                                                            Done
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </section>
                                )}

                                {summary.goalSignals.length > 0 && (
                                    <section
                                        className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3"
                                        aria-labelledby="bell-goals-title"
                                    >
                                        <div
                                            id="bell-goals-title"
                                            className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--wf-accent-teal)]"
                                        >
                                            Goal-matched live signals
                                        </div>
                                        <div className="divide-y divide-[color:var(--wf-border-subtle)]">
                                            {summary.goalSignals.map((signal) => {
                                                const signalThumb = resolveGoalSignalThumb(signal, goals);
                                                return (
                                                    <button
                                                        key={signal.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setOpen(false);
                                                            onNavigatePage(signal.targetPage);
                                                        }}
                                                        className="flex min-h-[44px] w-full items-center justify-between gap-2.5 py-2 text-left text-xs transition-colors hover:text-[color:var(--wf-text-strong)]"
                                                    >
                                                        <CatalogThumb
                                                            catalogId={signalThumb.catalogId}
                                                            name={signalThumb.name}
                                                            size="xs"
                                                        />
                                                        <span className="min-w-0 flex-1">
                                                            <span className="block truncate font-semibold text-[color:var(--wf-text-strong)]">
                                                                {signal.title}
                                                            </span>
                                                            <span className="block truncate text-[11px] text-[color:var(--wf-text-muted)]">
                                                                {signal.reason} · {signal.subtitle}
                                                            </span>
                                                        </span>
                                                        <svg
                                                            className="h-4 w-4 shrink-0 text-[color:var(--wf-accent-text)]"
                                                            viewBox="0 0 24 24"
                                                            fill="none"
                                                            stroke="currentColor"
                                                            strokeWidth="2"
                                                            aria-hidden="true"
                                                        >
                                                            <path d="M7 17 17 7M8 7h9v9" />
                                                        </svg>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </section>
                                )}

                                {showBaroInUrgent && baro && (
                                    <button
                                        type="button"
                                        onClick={() => openWorldState("traders", "baro")}
                                        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2.5 text-left text-xs transition-all hover:brightness-110"
                                    >
                                        <div className="min-w-0">
                                            <div className="font-semibold text-[color:var(--wf-accent-gold)]">
                                                Baro Ki&apos;Teer · {baro.location || "Relay"}
                                            </div>
                                            <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                Here now · {baro.inventory.length} items · Leaves in {formatBellExpiry(baro.expiry, now)}
                                            </div>
                                        </div>
                                        <span className="shrink-0 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                            Open →
                                        </span>
                                    </button>
                                )}

                                {urgentPendingCount === 0 && (
                                    <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-5 text-center text-xs text-[color:var(--wf-text-muted)]">
                                        {doneUrgentRows.length > 0
                                            ? "All visible urgent items completed."
                                            : "No urgent rare rewards, unowned weapon parts, limited events, or goal matches in this snapshot."}
                                    </div>
                                )}

                                <CompletedActivityDrawer
                                    rows={doneUrgentRows}
                                    expanded={completedOpenByTab.urgent}
                                    onToggle={() => toggleCompletedDrawer("urgent")}
                                />
                            </div>
                        )}

                        {activeTab === "alerts" && (
                            <div className="space-y-2">
                                {pendingAlertsAndEvents.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-5 text-center text-xs text-[color:var(--wf-text-muted)]">
                                        {doneAlertRows.length > 0
                                            ? "All visible Alerts and Events completed."
                                            : "No active Alerts or World Events in this snapshot."}
                                    </div>
                                ) : (
                                    pendingAlertsAndEvents.map((item) => {
                                        const completionKey = item.completionKey;
                                        const metaLine = [item.node, item.faction, item.levelRange]
                                            .filter(Boolean)
                                            .join(" · ");
                                        return (
                                            <article
                                                key={`${item.kind}:${item.id}`}
                                                className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3 text-xs"
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0 flex-1 space-y-1">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[color:var(--wf-text-dim)]">
                                                                {item.badge}
                                                            </span>
                                                            <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                                {item.kind === "alert"
                                                                    ? item.missionType || item.label
                                                                    : item.label}
                                                            </span>
                                                            {item.reward && (() => {
                                                                const thumb = resolveBellRewardThumb(item.reward);
                                                                return (
                                                                    <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] py-0.5 pl-0.5 pr-2 text-[10px] font-semibold text-[color:var(--wf-accent-gold)]">
                                                                        {thumb ? (
                                                                            <CatalogThumb catalogId={thumb.catalogId} name={thumb.name} size="xs" />
                                                                        ) : null}
                                                                        <span className="truncate">{item.reward}</span>
                                                                    </span>
                                                                );
                                                            })()}
                                                        </div>

                                                        <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                            {metaLine ? `${metaLine} · ` : ""}
                                                            <span className="font-mono tabular-nums text-[color:var(--wf-text-dim)]">
                                                                Ends in {formatBellExpiry(item.expiry, now)}
                                                            </span>
                                                        </div>

                                                        {item.description &&
                                                            item.description !== item.missionType && (
                                                                <p className="text-[11px] leading-relaxed text-[color:var(--wf-text)]">
                                                                    {item.description}
                                                                </p>
                                                            )}
                                                    </div>

                                                    <button
                                                        type="button"
                                                        disabled={!completionKey}
                                                        onClick={() => {
                                                            if (!completionKey) return;
                                                            if (item.kind === "event") {
                                                                toggleEventInstanceDone(completionKey);
                                                            } else {
                                                                setWorldStateActivityInstanceDone(completionKey, true);
                                                            }
                                                        }}
                                                        aria-pressed={false}
                                                        aria-label={`Mark as done: ${item.label}`}
                                                        className="min-h-[36px] shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-text-strong)] disabled:opacity-40"
                                                    >
                                                        Done
                                                    </button>
                                                </div>
                                            </article>
                                        );
                                    })
                                )}

                                <CompletedActivityDrawer
                                    rows={doneAlertRows}
                                    expanded={completedOpenByTab.alerts}
                                    onToggle={() => toggleCompletedDrawer("alerts")}
                                />
                            </div>
                        )}

                        {activeTab === "invasions" && (
                            <div className="space-y-2">
                                {pendingInvasions.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-5 text-center text-xs text-[color:var(--wf-text-muted)]">
                                        {doneInvasionRows.length > 0
                                            ? "All visible Invasions completed."
                                            : "No active Invasions in this snapshot."}
                                    </div>
                                ) : (
                                    pendingInvasions.map((inv) => (
                                        <article
                                            key={inv.invasionId}
                                            className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3 text-xs"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        {inv.highlightTag && (
                                                            <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--wf-accent-gold)]">
                                                                {inv.highlightTag}
                                                            </span>
                                                        )}
                                                        <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                            {inv.node}
                                                        </span>
                                                        {inv.desc && (
                                                            <span className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                                · {inv.desc}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="mt-1 text-[11px] text-[color:var(--wf-text-muted)]">
                                                        <span className={BELL_TONE_CLASS[inv.attackerTone]}>
                                                            {inv.attacker}
                                                        </span>
                                                        {" vs "}
                                                        <span className={BELL_TONE_CLASS[inv.defenderTone]}>
                                                            {inv.defender}
                                                        </span>
                                                        {" · "}
                                                        <span className="font-mono tabular-nums text-[color:var(--wf-text-dim)]">
                                                            {inv.completion.toFixed(0)}%
                                                        </span>
                                                    </div>
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() => toggleInvasionDone(inv.invasionId)}
                                                    aria-pressed={false}
                                                    aria-label={`Mark invasion done: ${inv.node}`}
                                                    className="min-h-[36px] shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-text-strong)]"
                                                >
                                                    Done
                                                </button>
                                            </div>

                                            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]">
                                                <div
                                                    className="h-full rounded-full bg-[color:var(--wf-accent-gold)]"
                                                    style={{ width: `${inv.completion}%` }}
                                                />
                                            </div>

                                            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                                                <InvasionSideRewards
                                                    attacker={inv.attacker}
                                                    defender={inv.defender}
                                                    attackerReward={inv.attackerReward}
                                                    defenderReward={inv.defenderReward}
                                                    attackerRewardData={inv.attackerRewardData}
                                                    defenderRewardData={inv.defenderRewardData}
                                                    vsInfestation={inv.vsInfestation}
                                                    marketPrices={invasionMarketPrices}
                                                    inventory={inventory}
                                                    mastery={mastery}
                                                    resolveFallbackThumb={resolveBellRewardThumb}
                                                />
                                            </div>
                                        </article>
                                    ))
                                )}

                                <CompletedActivityDrawer
                                    rows={doneInvasionRows}
                                    expanded={completedOpenByTab.invasions}
                                    onToggle={() => toggleCompletedDrawer("invasions")}
                                />
                            </div>
                        )}

                        {activeTab === "nightwave" && (
                            <div className="space-y-2">
                                {pendingNightwave.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-5 text-center text-xs text-[color:var(--wf-text-muted)]">
                                        {doneNightwaveRows.length > 0
                                            ? "All visible Nightwave acts completed."
                                            : "No active Nightwave acts in this snapshot."}
                                    </div>
                                ) : (
                                    pendingNightwave.map((act) => (
                                        <article
                                            key={act.id}
                                            className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3 text-xs"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 flex-1 space-y-1">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[color:var(--wf-accent-teal)]">
                                                            {act.badge === "WK" ? "WEEKLY" : act.badge}
                                                        </span>
                                                        {typeof act.reputation === "number" && (
                                                            <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[color:var(--wf-accent-gold)]">
                                                                +{act.reputation.toLocaleString()} Standing
                                                            </span>
                                                        )}
                                                        <span className="font-mono text-[10px] tabular-nums text-[color:var(--wf-text-dim)]">
                                                            {formatBellExpiry(act.expiry, now)}
                                                        </span>
                                                    </div>
                                                    <div className="font-semibold text-[color:var(--wf-text-strong)]">
                                                        {act.label}
                                                    </div>
                                                    {act.description && (
                                                        <p className="text-[11px] leading-relaxed text-[color:var(--wf-text)]">
                                                            {act.description}
                                                        </p>
                                                    )}
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() => toggleNightwaveChallengeDone(act.id)}
                                                    aria-pressed={false}
                                                    aria-label={`Mark as done: ${act.label}`}
                                                    className="min-h-[36px] shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:text-[color:var(--wf-text-strong)]"
                                                >
                                                    Done
                                                </button>
                                            </div>
                                        </article>
                                    ))
                                )}

                                <CompletedActivityDrawer
                                    rows={doneNightwaveRows}
                                    expanded={completedOpenByTab.nightwave}
                                    onToggle={() => toggleCompletedDrawer("nightwave")}
                                />
                            </div>
                        )}
                    </div>}

                    {/* Footer */}
                    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2">
                        <div className="min-w-0 text-[11px] text-[color:var(--wf-text-muted)]">
                            {baro && !isHidden("baro") ? (
                                <span className="block truncate">
                                    <span className="font-semibold text-[color:var(--wf-accent-gold)]">
                                        Baro Ki&apos;Teer
                                    </span>{" "}
                                    ·{" "}
                                    <span className="font-mono tabular-nums">
                                        {baroActive
                                            ? `Here now · ${formatBellExpiry(baro.expiry, now)}`
                                            : baroMs > 0
                                              ? `In ${formatBellExpiry(baro.activation, now)}`
                                              : "Scheduled"}
                                    </span>
                                </span>
                            ) : (
                                <span>
                                    Daily reset{" "}
                                    <span className="font-mono font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                        {dailyResetCountdown}
                                    </span>
                                </span>
                            )}
                            {baro && !isHidden("baro") && (
                                <span className="block text-[10px] text-[color:var(--wf-text-dim)]">
                                    Daily reset{" "}
                                    <span className="font-mono tabular-nums">{dailyResetCountdown}</span>
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => openWorldState("activities")}
                            className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] hover:underline"
                        >
                            <span>Open World State</span>
                            <svg
                                className="h-3.5 w-3.5"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                aria-hidden="true"
                            >
                                <path d="M7 17 17 7M8 7h9v9" />
                            </svg>
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
