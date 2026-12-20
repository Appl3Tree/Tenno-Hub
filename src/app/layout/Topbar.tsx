// ===== FILE: src/app/layout/Topbar.tsx =====
//
// Slim top bar: shows MR · name · platform icon · expand chevron.
// Clicking the profile area drops down the full edit panel (replaces old always-visible card).
// The bar itself is always exactly h-12 (48px). The dropdown is absolutely positioned.

import { useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useTrackerStore } from "../../store/store";
import { CloudAccountControl } from "../../cloud/CloudAccount";
import { getCurrentOrNextVoidTrader, isWorldStateEntryActive } from "../../lib/worldStateCache";
import { setPendingWorldStateTarget } from "../../lib/worldStateNavigation";
import { useWorldStateNow, useWorldStateSnapshot } from "../../lib/useWorldStateData";
import type { PageKey, WorldStateCategoryKey } from "../../domain/models/userState";
import { useVisibleWorldActivitySummary } from "../../lib/useVisibleWorldActivitySummary";
import { getWarframeStatProfileUrl } from "../../lib/warframeStatProfile";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { buildLiveOpportunities } from "../../domain/logic/liveOpportunities";
import { fmtMs, getNextResets } from "../../components/resetTracker/resetTrackerTime";
import {
    buildLiveBellSummary,
    formatBellExpiry,
    getBellBadgeCount,
    type BellFactionTone,
} from "./liveBellSummary";
import CatalogSearchPalette from "../../components/search/CatalogSearchPalette";
import PageJumpPalette from "../../components/search/PageJumpPalette";
import { getHandbookReturnPage, saveHandbookReturnPage } from "../../pages/handbook/handbookTypes";

type PlatformKey = "pc" | "ps" | "xb" | "swi" | "mob" | "and";
const EMPTY_WORLD_STATE_IDS: string[] = [];
const EMPTY_GOALS: never[] = [];
const EMPTY_COMPLETED_MAP: Record<string, boolean> = {};

type PlatformOption = {
    key: PlatformKey;
    label: string;
    baseUrl: string;
};

const PLATFORM_OPTIONS: PlatformOption[] = [
    { key: "pc",  label: "PC",          baseUrl: "https://api.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { key: "ps",  label: "PlayStation", baseUrl: "https://api-ps4.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { key: "xb",  label: "Xbox",        baseUrl: "https://api-xb1.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { key: "swi", label: "Switch",      baseUrl: "https://api-swi.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { key: "mob", label: "Mobile",      baseUrl: "https://api-mob.warframe.com/cdn/getProfileViewingData.php?playerId=" },
    { key: "and", label: "Android",     baseUrl: "https://api-and.warframe.com/cdn/getProfileViewingData.php?playerId=" },
];

function clampInt(value: unknown, fallback: number): number {
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.floor(n));
}

function formatInt(n: number | null): string {
    if (n === null) return "—";
    return Number(n).toLocaleString();
}

function normalizePlatformKey(raw: unknown): PlatformKey {
    const s = String(raw ?? "").trim().toLowerCase();
    if (s === "pc") return "pc";
    if (s === "ps" || s === "playstation" || s === "ps4" || s === "ps5") return "ps";
    if (s === "xb" || s === "xbox" || s === "xb1" || s === "xbsx") return "xb";
    if (s === "swi" || s === "switch") return "swi";
    if (s === "mob" || s === "mobile") return "mob";
    if (s === "and" || s === "android") return "and";
    return "pc";
}

function platformLabel(key: PlatformKey): "PC" | "PlayStation" | "Xbox" | "Switch" | "Mobile" | "Android" {
    const label = PLATFORM_OPTIONS.find((p) => p.key === key)?.label ?? "PC";
    if (label === "PlayStation") return "PlayStation";
    if (label === "Xbox") return "Xbox";
    if (label === "Switch") return "Switch";
    if (label === "Mobile") return "Mobile";
    if (label === "Android") return "Android";
    return "PC";
}


function PlatformIcon(props: { platform: PlatformKey; className?: string }) {
    const cls = props.className ?? "h-4 w-4";
    const common = { className: cls, viewBox: "0 0 24 24", fill: "none", xmlns: "http://www.w3.org/2000/svg" };

    switch (props.platform) {
        case "pc":
            return (
                <svg {...common}>
                    <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16h-11A2.5 2.5 0 0 1 4 13.5v-7Z" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M9 20h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M12 16v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
            );
        case "ps":
            return (
                <svg {...common}>
                    <path d="M7 17.5c0-3.5 0-8 5-8s5 4.5 5 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M9 8.5h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M12 6v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M9 18h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
            );
        case "xb":
            return (
                <svg {...common}>
                    <path d="M7.2 7.2c1.4-1.3 2.9-2.2 4.8-2.2s3.4.9 4.8 2.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M6 9.5c2.2 1.2 4 3.4 6 6 2-2.6 3.8-4.8 6-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z" stroke="currentColor" strokeWidth="1.6" />
                </svg>
            );
        case "swi":
            return (
                <svg {...common}>
                    <path d="M7 5h3.5a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 10.5 19H7A2 2 0 0 1 5 17V7a2 2 0 0 1 2-2Z" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M13.5 5H17a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3.5A1.5 1.5 0 0 1 12 17.5v-11A1.5 1.5 0 0 1 13.5 5Z" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M8 9h.01" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                    <path d="M16 15h.01" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
            );
        case "mob":
        case "and":
            return (
                <svg {...common}>
                    <path d="M9 4h6a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M11 17h2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
            );
    }
}

// ── Inline-editable stat cell ────────────────────────────────────────────────

type ActiveField = "mr" | "credits" | "platinum" | "accountId" | null;

function InlineStat({
    label,
    display,
    draft,
    isEditing,
    onActivate,
    onChange,
    onCommit,
    onCancel,
    inputType = "number",
    placeholder,
}: {
    label: string;
    display: string;
    draft: string;
    isEditing: boolean;
    onActivate: () => void;
    onChange: (v: string) => void;
    onCommit: () => void;
    onCancel: () => void;
    inputType?: "number" | "text";
    placeholder?: string;
}) {
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isEditing) {
            inputRef.current?.focus();
            inputRef.current?.select();
        }
    }, [isEditing]);

    return (
        <div
            className={[
                "wf-inline-stat min-w-0 rounded-lg border px-3 py-2.5 transition-colors",
                isEditing
                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-2)]"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] cursor-text hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
            ].join(" ")}
        >
            <div className="flex items-center justify-between">
                <span className="text-xs text-[color:var(--wf-text-muted)]">{label}</span>
                {!isEditing && (
                    <span aria-hidden="true" className="text-xs text-[color:var(--wf-text-dim)] select-none">
                        ✎
                    </span>
                )}
            </div>
            {isEditing ? (
                <input
                    ref={inputRef}
                    type={inputType}
                    min={inputType === "number" ? 0 : undefined}
                    aria-label={label}
                    className="mt-0.5 w-full bg-transparent font-mono text-sm text-[color:var(--wf-text-strong)] focus:outline-none"
                    value={draft}
                    placeholder={placeholder}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter")  { e.preventDefault(); onCommit(); }
                        if (e.key === "Escape") { e.preventDefault(); onCancel(); }
                    }}
                    onBlur={onCommit}
                />
            ) : (
                <button
                    type="button"
                    onClick={onActivate}
                    aria-label={`Edit ${label}`}
                    title={`Edit ${label}`}
                    className={["mt-1 block w-full text-left font-mono text-[color:var(--wf-text-strong)] focus-visible:rounded-sm", inputType === "text" ? "break-all text-sm" : "break-words text-base font-semibold"].join(" ")}
                >
                    {display}
                </button>
            )}
        </div>
    );
}

// ── Notification Bell ─────────────────────────────────────────────────────────

const BELL_TONE_CLASS: Record<BellFactionTone, string> = {
    grineer: "text-[color:var(--wf-danger)]",
    corpus: "text-[color:var(--wf-info)]",
    infested: "text-[color:var(--wf-success)]",
    orokin: "text-[color:var(--wf-accent-gold)]",
    tenno: "text-[color:var(--wf-accent-teal)]",
    neutral: "text-[color:var(--wf-text-muted)]",
};

function NotificationBell({ onNavigatePage }: { onNavigatePage: (page: PageKey) => void }) {
    const [open, setOpen] = useState(false);
    const snapshot = useWorldStateSnapshot();
    const { data, isLoading, isRefreshing, error, fetchedAt } = snapshot;
    const loading = isLoading || isRefreshing;
    const now = useWorldStateNow();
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
        completedPrereqs,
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
            completedPrereqs: s.state.prereqs?.completed ?? EMPTY_COMPLETED_MAP,
            nodeCompleted: s.state.missions?.nodeCompleted ?? EMPTY_COMPLETED_MAP,
            masteryRank: s.state.player?.masteryRank ?? null,
        })),
    );

    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);
    const toggleInvasionDone = useTrackerStore((s) => s.toggleInvasionDone);
    const toggleNightwaveChallengeDone = useTrackerStore((s) => s.toggleNightwaveChallengeDone);
    const toggleEventInstanceDone = useTrackerStore((s) => s.toggleEventInstanceDone);

    const activitySummary = useVisibleWorldActivitySummary(data, now);
    const isHidden = (category: string) =>
        hiddenWorldStateCategories.includes(category as WorldStateCategoryKey);
    const baroWindow = data ? getCurrentOrNextVoidTrader(data.voidTraders, now) : null;
    const baro = baroWindow?.trader ?? data?.voidTrader ?? null;
    const baroActive = baroWindow ? baroWindow.active : Boolean(baro && isWorldStateEntryActive(baro, now));
    const varziaActive = Boolean(data?.vaultTrader && isWorldStateEntryActive(data.vaultTrader, now));
    const sentientActive = Boolean(data?.sentientOutposts && isWorldStateEntryActive(data.sentientOutposts, now));
    const baroMs = baro ? new Date(baro.activation).getTime() - now : 0;

    const opportunities = useMemo(() => {
        if (!data) return [];
        return buildLiveOpportunities({
            snapshot,
            now,
            goals,
            inventory,
            completedPrereqs,
            starChartCompletedNodes: nodeCompleted,
            spoilerProtectionEnabled: spoilerProtection,
            masteryRank,
        });
    }, [completedPrereqs, data, goals, inventory, masteryRank, nodeCompleted, now, snapshot, spoilerProtection]);

    const summary = useMemo(
        () =>
            buildLiveBellSummary({
                invasions: isHidden("invasions") ? [] : activitySummary.invasions,
                alerts: isHidden("alerts") ? [] : activitySummary.alerts,
                events: isHidden("events") ? [] : activitySummary.events,
                nightwave: isHidden("nightwave") ? [] : activitySummary.nightwave,
                opportunities,
                now,
                doneInvasions: new Set(doneInvasions),
                doneAlerts: new Set(doneActivityInstances),
                doneEvents: new Set(doneEventInstances),
                doneNightwave: new Set(doneNightwaveChallenges),
            }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [
            activitySummary.alerts,
            activitySummary.events,
            activitySummary.invasions,
            activitySummary.nightwave,
            doneActivityInstances,
            doneEventInstances,
            doneInvasions,
            doneNightwaveChallenges,
            hiddenWorldStateCategories,
            now,
            opportunities,
        ],
    );

    const badgeCount = getBellBadgeCount(summary, {
        baroActive: !isHidden("baro") && baroActive,
        sentientActive: !isHidden("sentient") && sentientActive,
        varziaActive: !isHidden("varzia") && varziaActive,
    });

    const dailyResetCountdown = useMemo(
        () => fmtMs(getNextResets(new Date(now)).primary_daily.getTime() - now),
        [now],
    );

    useEffect(() => {
        if (!open) return;
        function onOutsideClick(event: MouseEvent) {
            if (bellRef.current && !bellRef.current.contains(event.target as Node)) setOpen(false);
        }
        function onEscape(event: KeyboardEvent) {
            if (event.key !== "Escape") return;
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

    const hasContent =
        summary.urgentRewards.length > 0 ||
        summary.goalSignals.length > 0 ||
        summary.activeItems.length > 0 ||
        (!isHidden("baro") && Boolean(baro)) ||
        (!isHidden("varzia") && varziaActive) ||
        (!isHidden("sentient") && sentientActive);

    return (
        <div className="relative" ref={bellRef}>
            <button
                ref={bellButtonRef}
                type="button"
                onClick={() => setOpen((value) => !value)}
                className={`relative flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                    open
                        ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-selection)] text-[color:var(--wf-text-strong)]"
                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                }`}
                title="Live events and urgent alerts"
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
                    className="wf-popover absolute right-0 top-full z-50 mt-1 flex max-h-[85vh] w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border"
                >
                    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] px-4 py-3">
                        <div className="min-w-0">
                            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                Live events &amp; urgent alerts
                            </div>
                            <div className="mt-0.5 text-[10px] text-[color:var(--wf-text-dim)]">
                                {fetchedAt
                                    ? `Updated ${new Date(fetchedAt).toLocaleTimeString()}`
                                    : "Connecting..."}
                            </div>
                        </div>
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
                    </div>

                    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
                        {error && (
                            <div className="rounded-lg border border-[color:var(--wf-warning)] bg-[color:var(--wf-warning-soft)] px-2.5 py-2 text-[10px] text-[color:var(--wf-warning)]">
                                Using last saved World State — refresh failed.
                            </div>
                        )}
                        {!data && !loading && (
                            <div className="px-2 py-4 text-center text-xs text-[color:var(--wf-text-muted)]">
                                No world state available.
                            </div>
                        )}

                        {summary.urgentRewards.length > 0 && (
                            <section
                                className="rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2.5"
                                aria-labelledby="bell-urgent-title"
                            >
                                <div
                                    id="bell-urgent-title"
                                    className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--wf-accent-text)]"
                                >
                                    Urgent rewards &amp; invasions
                                </div>
                                <div className="space-y-2.5">
                                    {summary.urgentRewards.slice(0, 4).map((item) => (
                                        <div
                                            key={item.invasionId}
                                            className="border-t border-[color:var(--wf-border-subtle)] pt-2 first:border-0 first:pt-0"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span
                                                    className={`truncate text-xs font-semibold ${
                                                        item.isDone
                                                            ? "text-[color:var(--wf-text-disabled)] line-through"
                                                            : "text-[color:var(--wf-text-strong)]"
                                                    }`}
                                                >
                                                    <span className="text-[color:var(--wf-accent-gold)]">
                                                        {item.highlightTag}
                                                    </span>
                                                    {" · "}
                                                    {item.rewardSummary}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        item.kind === "alert" && item.completionKey
                                                            ? setWorldStateActivityInstanceDone(item.completionKey, !item.isDone)
                                                            : toggleInvasionDone(item.invasionId)
                                                    }
                                                    aria-pressed={item.isDone}
                                                    aria-label={`${
                                                        item.isDone
                                                            ? `Mark ${item.kind} not done`
                                                            : `Mark ${item.kind} done`
                                                    }: ${item.node}`}
                                                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                                                        item.isDone
                                                            ? "border-[color:var(--wf-success)] bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                            : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]"
                                                    }`}
                                                >
                                                    {item.isDone ? "Done ✓" : "Done"}
                                                </button>
                                            </div>
                                            <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px]">
                                                <span className="truncate text-[color:var(--wf-text-muted)]">
                                                    {item.displayLabel} ·{" "}
                                                    <span className={BELL_TONE_CLASS[item.attackerTone]}>
                                                        {item.attacker}
                                                    </span>{" "}
                                                    {item.defender ? <>
                                                        {" "}vs{" "}
                                                        <span className={BELL_TONE_CLASS[item.defenderTone]}>
                                                            {item.defender}
                                                        </span>
                                                    </> : null}
                                                </span>
                                                <span className="shrink-0 font-mono tabular-nums text-[color:var(--wf-text-dim)]">
                                                    {item.completion.toFixed(0)}%
                                                </span>
                                            </div>
                                            <div className="mt-1 h-1 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]">
                                                <div
                                                    className="h-full rounded-full bg-[color:var(--wf-accent-gold)]"
                                                    style={{ width: `${item.completion}%` }}
                                                />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </section>
                        )}

                        {summary.goalSignals.length > 0 && (
                            <section
                                className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-3 py-2.5"
                                aria-labelledby="bell-goals-title"
                            >
                                <div
                                    id="bell-goals-title"
                                    className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--wf-accent-teal)]"
                                >
                                    Goal-matched live signals
                                </div>
                                <div className="divide-y divide-[color:var(--wf-border-subtle)]">
                                    {summary.goalSignals.map((signal) => (
                                        <button
                                            key={signal.id}
                                            type="button"
                                            onClick={() => {
                                                setOpen(false);
                                                onNavigatePage(signal.targetPage);
                                            }}
                                            className="flex w-full items-center justify-between gap-2 py-1.5 text-left text-xs transition-colors hover:text-[color:var(--wf-text-strong)]"
                                        >
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate font-semibold text-[color:var(--wf-text-strong)]">
                                                    {signal.title}
                                                </span>
                                                <span className="block truncate text-[10px] text-[color:var(--wf-text-muted)]">
                                                    {signal.reason} · {signal.subtitle}
                                                </span>
                                            </span>
                                            <svg
                                                className="h-3.5 w-3.5 shrink-0 text-[color:var(--wf-accent-text)]"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="2"
                                                aria-hidden="true"
                                            >
                                                <path d="M7 17 17 7M8 7h9v9" />
                                            </svg>
                                        </button>
                                    ))}
                                </div>
                            </section>
                        )}

                        {summary.activeItems.length > 0 && (
                            <section
                                className="rounded-lg bg-[color:var(--wf-surface-2)] px-3 py-2.5"
                                aria-labelledby="bell-events-title"
                            >
                                <div
                                    id="bell-events-title"
                                    className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]"
                                >
                                    Active events &amp; alerts
                                </div>
                                <div className="divide-y divide-[color:var(--wf-border-subtle)]">
                                    {summary.activeItems.slice(0, 8).map((item) => {
                                        const completionKey = item.completionKey;
                                        const done = item.isDone;
                                        return (
                                            <div key={`${item.kind}:${item.id}`} className="flex items-center gap-2 py-2 text-xs">
                                                <button
                                                    type="button"
                                                    disabled={!completionKey}
                                                    onClick={() => {
                                                        if (!completionKey) return;
                                                        if (item.kind === "nightwave") {
                                                            toggleNightwaveChallengeDone(completionKey);
                                                        } else if (item.kind === "event") {
                                                            toggleEventInstanceDone(completionKey);
                                                        } else {
                                                            setWorldStateActivityInstanceDone(completionKey, !done);
                                                        }
                                                    }}
                                                    aria-pressed={done}
                                                    aria-label={`${done ? "Mark as not done" : "Mark as done"}: ${item.label}`}
                                                    className={`grid h-4 w-4 shrink-0 place-items-center rounded border border-[color:var(--wf-border-subtle)] text-[10px] transition-colors ${
                                                        done
                                                            ? "bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                            : "text-transparent hover:text-[color:var(--wf-text-dim)]"
                                                    }`}
                                                >
                                                    ✓
                                                </button>
                                                <span className="shrink-0 rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1 py-px font-mono text-[8px] font-bold text-[color:var(--wf-text-dim)]">
                                                    {item.badge}
                                                </span>
                                                <span
                                                    className={`min-w-0 flex-1 truncate ${
                                                        done
                                                            ? "text-[color:var(--wf-text-disabled)] line-through"
                                                            : "text-[color:var(--wf-text)]"
                                                    }`}
                                                    title={item.subtitle || item.label}
                                                >
                                                    {item.label}
                                                </span>
                                                <span className="shrink-0 font-mono text-[10px] tabular-nums text-[color:var(--wf-text-dim)]">
                                                    {formatBellExpiry(item.expiry, now)}
                                                </span>
                                            </div>
                                        );
                                    })}
                                    {summary.activeItems.length > 8 && (
                                        <div className="pt-1.5 text-[10px] font-medium text-[color:var(--wf-text-dim)]">
                                            +{summary.activeItems.length - 8} more
                                        </div>
                                    )}
                                </div>
                            </section>
                        )}

                        {varziaActive && !isHidden("varzia") && (
                            <button
                                type="button"
                                onClick={() => {
                                    setPendingWorldStateTarget({ tab: "traders", anchor: "varzia" });
                                    setOpen(false);
                                    onNavigatePage("world_state");
                                }}
                                className="w-full text-left rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:brightness-110 transition-all cursor-pointer"
                            >
                                Varzia · Prime Resurgence active
                                {data?.vaultTrader?.expiry
                                    ? ` · ${formatBellExpiry(data.vaultTrader.expiry, now)}`
                                    : ""}
                            </button>
                        )}

                        {sentientActive && !isHidden("sentient") && (
                            <button
                                type="button"
                                onClick={() => {
                                    setPendingWorldStateTarget({ tab: "overview", anchor: "sentient-outpost" });
                                    setOpen(false);
                                    onNavigatePage("world_state");
                                }}
                                className="w-full text-left rounded-lg border border-[color:var(--wf-danger)] bg-[color:var(--wf-danger-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-danger)] hover:brightness-110 transition-all cursor-pointer"
                            >
                                Sentient Outpost active
                                {data?.sentientOutposts?.expiry
                                    ? ` · ${formatBellExpiry(data.sentientOutposts.expiry, now)}`
                                    : ""}
                            </button>
                        )}

                        {!hasContent && (
                            <div className="px-2 py-4 text-center text-xs text-[color:var(--wf-text-muted)]">
                                No urgent events right now.
                            </div>
                        )}
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2">
                        <div className="min-w-0 text-[10px] text-[color:var(--wf-text-muted)]">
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
                                <span className="block text-[9px] text-[color:var(--wf-text-dim)]">
                                    Daily reset{" "}
                                    <span className="font-mono tabular-nums">{dailyResetCountdown}</span>
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                setOpen(false);
                                onNavigatePage("world_state");
                            }}
                            className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:underline"
                        >
                            <span>Open World State</span>
                            <svg
                                className="h-3 w-3"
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

// ── Topbar ────────────────────────────────────────────────────────────────────

export default function Topbar({ onMenuToggle, mobileNavOpen }: { onMenuToggle: () => void; mobileNavOpen: boolean }) {
    const activePage    = useTrackerStore((s) => s.state.ui.activePage);
    const masteryRank   = useTrackerStore((s) => s.state.player.masteryRank);
    const displayName   = useTrackerStore((s) => s.state.player.displayName);
    const clanName      = useTrackerStore((s) => s.state.player.clanName);
    const accountId     = useTrackerStore((s) => s.state.player.accountId ?? "");
    const platformRaw   = useTrackerStore((s) => s.state.player.platform);
    const platform      = normalizePlatformKey(platformRaw);
    const credits       = useTrackerStore((s) => s.state.inventory.credits);
    const platinum      = useTrackerStore((s) => s.state.inventory.platinum);

    const setActivePage                = useTrackerStore((s) => s.setActivePage);
    const setMasteryRank               = useTrackerStore((s) => s.setMasteryRank);
    const setCredits                   = useTrackerStore((s) => s.setCredits);
    const setPlatinum                  = useTrackerStore((s) => s.setPlatinum);
    const setAccountId                 = useTrackerStore((s) => s.setAccountId);
    const setPlatform                  = useTrackerStore((s) => s.setPlatform);
    const importProfileViewingDataJson = useTrackerStore((s) => s.importProfileViewingDataJson);
    const importProfileFromWarframeStatApi = useTrackerStore((s) => s.importProfileFromWarframeStatApi);

    const [open,         setOpen]         = useState(false);
    const [activeField,  setActiveField]  = useState<ActiveField>(null);
    const [mrDraft,      setMrDraft]      = useState("");
    const [creditsDraft, setCreditsDraft] = useState("");
    const [platDraft,    setPlatDraft]    = useState("");
    const [accountDraft, setAccountDraft] = useState("");
    const [profileStatus, setProfileStatus] = useState("");
    const [showPastePanel, setShowPastePanel] = useState(false);
    const [pasteText, setPasteText] = useState("");
    const [apiImporting, setApiImporting] = useState(false);
    const [lastImportedAt, setLastImportedAt] = useState<string | null>(
        () => localStorage.getItem("wft_last_profile_import") ?? null
    );
    const [pendingImport, setPendingImport] = useState<{ label: string; execute: () => Promise<void> } | null>(null);
    const selectedPlatformOption = useMemo(
        () => PLATFORM_OPTIONS.find((opt) => opt.key === platform) ?? PLATFORM_OPTIONS[0],
        [platform]
    );
    const profileViewingDataUrl = useMemo(() => {
        const id = String(accountId ?? "").trim();
        if (!id) return "";
        return `${selectedPlatformOption.baseUrl}${encodeURIComponent(id)}`;
    }, [accountId, selectedPlatformOption]);

    const fileRef         = useRef<HTMLInputElement | null>(null);
    const panelRef        = useRef<HTMLDivElement | null>(null);
    const profileToggleRef = useRef<HTMLButtonElement | null>(null);
    const isHandbookActive = activePage === "handbook";

    useEffect(() => {
        if (activePage !== "handbook") {
            saveHandbookReturnPage(activePage);
        }
    }, [activePage]);

    function handleToggleHandbook() {
        if (activePage === "handbook") {
            setActivePage(getHandbookReturnPage("dashboard"));
        } else {
            saveHandbookReturnPage(activePage);
            setActivePage("handbook");
        }
    }

    // Close panel on outside click; commit any in-progress edit first
    useEffect(() => {
        if (!open) return;
        function onMouseDown(e: MouseEvent) {
            if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
                // Don't discard — just close; the field's onBlur will have already committed
                setOpen(false);
                setActiveField(null);
            }
        }
        function onKeyDown(e: KeyboardEvent) {
            if (e.key !== "Escape") return;
            e.preventDefault();
            setOpen(false);
            setActiveField(null);
            profileToggleRef.current?.focus();
        }
        document.addEventListener("mousedown", onMouseDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onMouseDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [open]);

    // ── Per-field activate / commit / cancel ──

    function activate(field: ActiveField) {
        switch (field) {
            case "mr":        setMrDraft(masteryRank === null ? "" : String(masteryRank)); break;
            case "credits":   setCreditsDraft(String(credits ?? 0)); break;
            case "platinum":  setPlatDraft(String(platinum ?? 0)); break;
            case "accountId": setAccountDraft(String(accountId ?? "")); break;
        }
        setActiveField(field);
    }

    function commit(field: ActiveField) {
        if (activeField !== field) return; // stale blur, ignore
        switch (field) {
            case "mr":        setMasteryRank(mrDraft.trim() === "" ? null : clampInt(mrDraft, 0)); break;
            case "credits":   setCredits(clampInt(creditsDraft, 0)); break;
            case "platinum":  setPlatinum(clampInt(platDraft, 0)); break;
            case "accountId":
                if (!setAccountId(accountDraft.trim())) setProfileStatus("Use a separate profile or replace the full backup to change accounts.");
                break;
        }
        setActiveField(null);
    }

    function cancel() { setActiveField(null); }

    async function handleApiImport() {
        const id = String(accountId ?? "").trim();
        if (!id) { setProfileStatus("Set Account ID first."); return; }
        setApiImporting(true);
        setProfileStatus("Fetching profile from warframestat.us...");
        try {
            const { fetchWarframeStatProfile } = await import("../../lib/warframeStatProfile");
            const profile = await fetchWarframeStatProfile(id);
            setProfileStatus("");
            setPendingImport({
                label: `WarframeStatus profile - ${profile.displayName}`,
                execute: () => handleImportResult(importProfileFromWarframeStatApi(profile)),
            });
        } catch (e: unknown) {
            const message = e instanceof Error ? e.message : String(e);
            setProfileStatus(`WarframeStatus fetch failed: ${message}. Try opening the official profile page and pasting its JSON.`);
        } finally {
            setApiImporting(false);
        }
    }
    async function handleImportResult(
        result: Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string }
    ) {
        const res = await result;
        if (!res.ok) {
            setProfileStatus(res.error ?? "Import failed.");
        } else {
            const ts = new Date().toLocaleString();
            localStorage.setItem("wft_last_profile_import", ts);
            setLastImportedAt(ts);
            setProfileStatus(`Profile imported at ${ts}`);
            setShowPastePanel(false);
            setPasteText("");
        }
    }

    function choosePlatform(next: PlatformKey) {
        setPlatform(platformLabel(next));
        setProfileStatus("");
    }

    function handleOpenWarframeStatProfilePage() {
        if (!getWarframeStatProfileUrl(accountId)) {
            setProfileStatus("Enter your Account ID above before opening the profile data page.");
            activate("accountId");
            return;
        }
        window.open(getWarframeStatProfileUrl(accountId), "_blank", "noopener,noreferrer");
        setProfileStatus("");
    }

    return (
        <div className="relative z-50" ref={panelRef}>

            {/* ── Slim bar ── */}
            <div className="wf-topbar border-b backdrop-blur-sm">
                <div className="flex min-h-12 items-center gap-3 px-3 py-2 md:px-4">
                    <div className="flex min-w-0 flex-1 items-center gap-2 lg:max-w-[280px]">
                        {!isHandbookActive && (
                            <button
                                type="button"
                                onClick={onMenuToggle}
                                className="lg:hidden rounded-lg p-2 text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"}
                                aria-expanded={mobileNavOpen}
                                aria-controls="mobile-workspace-navigation"
                                aria-haspopup="dialog"
                            >
                                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    {mobileNavOpen ? <path d="M18 6 6 18M6 6l12 12" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
                                </svg>
                            </button>
                        )}
                        <img src={`${import.meta.env.BASE_URL}favicon-rounded-512x512.png`} alt="Tenno Hub" className="h-6 w-6 shrink-0" />
                        <span className="hidden sm:inline truncate text-sm font-semibold text-[color:var(--wf-text-strong)] tracking-wide">Tenno Hub</span>
                        <div className="hidden lg:block">
                            <PageJumpPalette activePage={activePage} onSelectPage={(route) => setActivePage(route.key)} />
                        </div>
                    </div>

                    <div className="hidden min-w-0 flex-1 justify-center lg:flex">
                        <div className="w-full max-w-[760px]">
                            <CatalogSearchPalette />
                        </div>
                    </div>

                    <div className="ml-auto flex shrink-0 items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={handleToggleHandbook}
                            aria-label="Open Tenno's Handbook"
                            aria-pressed={isHandbookActive}
                            title="Tenno's Handbook — Mechanics, FAQs & Obscure Facts"
                            className={[
                                "relative flex h-9 w-9 items-center justify-center rounded-lg border transition-colors",
                                isHandbookActive
                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                            ].join(" ")}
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
                                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                            </svg>
                        </button>
                        <NotificationBell onNavigatePage={setActivePage} />
                        <CloudAccountControl />

                        <button
                            ref={profileToggleRef}
                            type="button"
                            onClick={() => { setOpen((v) => !v); if (open) setActiveField(null); }}
                            className={[
                                "flex shrink-0 items-center gap-2.5 rounded-lg border px-3 py-1.5 transition-colors",
                                open
                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-text-strong)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                            ].join(" ")}
                            aria-expanded={open}
                            aria-controls="profile-popover"
                            aria-label={`Open profile settings${displayName ? ` for ${displayName}` : ""}`}
                        >
                            <PlatformIcon platform={platform} className="h-3.5 w-3.5 text-[color:var(--wf-text-muted)]" />
                            <span className="text-xs font-mono">
                                MR <span className="text-[color:var(--wf-text-strong)] font-semibold">{masteryRank ?? "—"}</span>
                            </span>
                            <span className="hidden sm:inline text-[color:var(--wf-text-dim)]">·</span>
                            <span className="hidden sm:inline text-xs font-mono">
                                <span className="text-yellow-400">₢</span>{" "}
                                <span className="text-[color:var(--wf-text)]">{Number(credits ?? 0).toLocaleString()}</span>
                            </span>
                            <span className="hidden md:inline text-[color:var(--wf-text-dim)]">·</span>
                            <span className="hidden md:inline text-xs font-mono">
                                <span className="text-cyan-400">◈</span>{" "}
                                <span className="text-[color:var(--wf-text)]">{Number(platinum ?? 0).toLocaleString()}</span>
                            </span>
                            {displayName && (
                                <>
                                    <span className="hidden lg:inline text-[color:var(--wf-text-dim)]">·</span>
                                    <span className="hidden xl:inline max-w-[140px] truncate text-xs text-[color:var(--wf-text)]">{displayName}</span>
                                </>
                            )}
                            <svg
                                className={["h-3.5 w-3.5 text-[color:var(--wf-text-dim)] transition-transform", open ? "rotate-180" : ""].join(" ")}
                                viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                            >
                                <path d="M6 9l6 6 6-6" />
                            </svg>
                        </button>
                    </div>
                </div>

                <div className="border-t border-[color:var(--wf-border-subtle)] px-3 py-2 lg:hidden md:px-4">
                    <div className="flex items-center gap-2">
                        <PageJumpPalette activePage={activePage} onSelectPage={(route) => setActivePage(route.key)} />
                        <div className="min-w-0 flex-1">
                            <CatalogSearchPalette />
                        </div>
                    </div>
                </div>
            </div>

            {/* Profile settings */}
            {open && (
                <div
                    id="profile-popover"
                    role="region"
                    aria-label="Profile settings"
                    className="wf-popover absolute right-4 top-full z-50 mt-1 max-h-[calc(100dvh-8rem)] w-[440px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border lg:max-h-[calc(100dvh-5rem)]"
                >
                    <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] px-5 py-4">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
                                <circle cx="12" cy="8" r="3.2" />
                                <path d="M5.5 19c.6-3.4 2.9-5.4 6.5-5.4s5.9 2 6.5 5.4" />
                            </svg>
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-[color:var(--wf-text-muted)]">Warframe profile</div>
                            <div className="truncate text-lg font-semibold leading-tight text-[color:var(--wf-text-strong)]">{displayName || "Unnamed profile"}</div>
                            {clanName && <div className="mt-0.5 truncate text-xs text-[color:var(--wf-text-muted)]" title={clanName}>{clanName}</div>}
                        </div>
                        <button
                            type="button"
                            aria-label="Close profile settings"
                            onClick={() => { setOpen(false); setActiveField(null); profileToggleRef.current?.focus(); }}
                            className="self-start rounded-lg p-2 text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                        >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-4 w-4" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                        </button>
                    </div>

                    <div className="space-y-5 px-5 py-4">
                        <section aria-label="Profile details" className="space-y-3">
                            <div className="grid grid-cols-3 gap-2">
                                <InlineStat label="MR" display={formatInt(masteryRank)} draft={mrDraft}
                                    isEditing={activeField === "mr"} onActivate={() => activate("mr")}
                                    onChange={setMrDraft} onCommit={() => commit("mr")} onCancel={cancel} />
                                <InlineStat label="Credits" display={Number(credits ?? 0).toLocaleString()} draft={creditsDraft}
                                    isEditing={activeField === "credits"} onActivate={() => activate("credits")}
                                    onChange={setCreditsDraft} onCommit={() => commit("credits")} onCancel={cancel} />
                                <InlineStat label="Platinum" display={Number(platinum ?? 0).toLocaleString()} draft={platDraft}
                                    isEditing={activeField === "platinum"} onActivate={() => activate("platinum")}
                                    onChange={setPlatDraft} onCommit={() => commit("platinum")} onCancel={cancel} />
                            </div>
                            <div className="space-y-2">
                                <InlineStat label="Account ID" display={accountId || "Set account ID"} draft={accountDraft}
                                    isEditing={activeField === "accountId"} onActivate={() => activate("accountId")}
                                    onChange={setAccountDraft} onCommit={() => commit("accountId")} onCancel={cancel}
                                    inputType="text" placeholder="Enter your Warframe Account ID" />
                                <label className="flex items-center justify-between gap-3 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2">
                                    <span className="text-sm text-[color:var(--wf-text-muted)]">Platform</span>
                                    <span className="flex items-center gap-2 text-[color:var(--wf-text-strong)]">
                                        <PlatformIcon platform={platform} className="h-4 w-4" />
                                        <select
                                            aria-label="Warframe platform"
                                            value={platform}
                                            onChange={event => choosePlatform(normalizePlatformKey(event.target.value))}
                                            className="rounded bg-[color:var(--wf-surface-dialog)] px-1 py-1 text-sm text-[color:var(--wf-text-strong)]"
                                        >
                                            {PLATFORM_OPTIONS.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
                                        </select>
                                    </span>
                                </label>
                            </div>
                        </section>

                        <section aria-label="Import profile" className="space-y-3 border-t border-[color:var(--wf-border-subtle)] pt-4">
                            <div>
                                <h2 className="text-base font-semibold text-[color:var(--wf-text-strong)]">Import profile</h2>
                                <p className="mt-0.5 text-sm text-[color:var(--wf-text-muted)]">Update your progress from Warframe.</p>
                            </div>
                            <button
                                type="button"
                                onClick={handleApiImport}
                                disabled={!String(accountId ?? "").trim() || apiImporting}
                                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[color:var(--wf-accent-primary)] px-4 py-2.5 text-sm font-semibold text-[#101326] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
                                {apiImporting ? "Syncing…" : "Sync via WarframeStatus"}
                            </button>
                            <div className="grid grid-cols-2 gap-2">
                                <button type="button" onClick={() => setShowPastePanel(v => !v)} aria-expanded={showPastePanel}
                                    className="rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-sm font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]">
                                    {showPastePanel ? "Hide paste" : "Paste JSON"}
                                </button>
                                <button type="button" onClick={() => fileRef.current?.click()}
                                    className="rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-sm font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]">
                                    Import file
                                </button>
                            </div>
                            <input
                                ref={fileRef}
                                type="file"
                                accept="application/json,.json,text/html,.htm,.html"
                                className="hidden"
                                onChange={async (event) => {
                                    const input = event.currentTarget;
                                    const file = input.files?.[0];
                                    if (!file) return;
                                    const raw = await file.text();
                                    setPendingImport({
                                        label: "File: " + file.name,
                                        execute: () => handleImportResult(importProfileViewingDataJson(raw)),
                                    });
                                    input.value = "";
                                }}
                            />
                            {showPastePanel && (
                                <div className="space-y-2">
                                    <label className="block text-sm text-[color:var(--wf-text-muted)]" htmlFor="profile-json">Official Profile Data (JSON)</label>
                                    <textarea id="profile-json" value={pasteText} onChange={event => setPasteText(event.target.value)}
                                        placeholder='{"Results":[…]}'
                                        className="h-28 w-full resize-y rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-2 font-mono text-xs text-[color:var(--wf-text-strong)]" />
                                    <div className="flex gap-2">
                                        <button type="button" disabled={!pasteText.trim()}
                                            onClick={() => setPendingImport({ label: "Pasted JSON", execute: () => handleImportResult(importProfileViewingDataJson(pasteText)) })}
                                            className="rounded-lg bg-[color:var(--wf-accent-soft)] px-3 py-2 text-sm font-medium text-[color:var(--wf-accent-text)] disabled:opacity-50">
                                            Import JSON
                                        </button>
                                        <button type="button" onClick={() => { setPasteText(""); setShowPastePanel(false); }}
                                            className="rounded-lg px-3 py-2 text-sm text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]">Cancel</button>
                                    </div>
                                </div>
                            )}
                            {pendingImport && (
                                <div className="space-y-2 rounded-lg border border-[color:var(--wf-warning)] bg-[color:var(--wf-warning-soft)] p-3">
                                    <div className="text-sm font-semibold text-[color:var(--wf-warning)]">Confirm import</div>
                                    <p className="break-words text-sm text-[color:var(--wf-text)]">{pendingImport.label} will overwrite matching items in your current profile.</p>
                                    <div className="flex gap-2">
                                        <button type="button" onClick={async () => { await pendingImport.execute(); setPendingImport(null); }}
                                            className="rounded-lg bg-amber-600 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-700">Confirm import</button>
                                        <button type="button" onClick={() => setPendingImport(null)}
                                            className="rounded-lg px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]">Cancel</button>
                                    </div>
                                </div>
                            )}
                            {(profileStatus || lastImportedAt) && (
                                <p role="status" className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                                    {profileStatus || "Last imported: " + lastImportedAt}
                                </p>
                            )}
                        </section>

                        <details className="group border-t border-[color:var(--wf-border-subtle)] pt-3">
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg py-1 text-sm font-medium text-[color:var(--wf-text)] [&::-webkit-details-marker]:hidden">
                                <span>Import help and Account ID</span>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 text-[color:var(--wf-text-muted)] transition-transform group-open:rotate-180" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                            </summary>
                            <div className="space-y-3 pt-3 text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                                <p>Sync via WarframeStatus for a quick update, or paste official profile data for the fullest import.</p>
                                <p className="flex items-center gap-1">Need your Account ID? <button type="button" className="text-[color:var(--wf-accent-text)] underline underline-offset-2" onClick={() => { setActivePage("diagnostics"); setOpen(false); }}>Open Settings → Troubleshooting</button> for the short DevTools cookie guide.</p>
                                <div className="flex flex-wrap gap-2">
                                    <button type="button" onClick={handleOpenWarframeStatProfilePage} disabled={!getWarframeStatProfileUrl(accountId)}
                                        className="rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-50">WarframeStatus data ↗</button>
                                    <button type="button" onClick={() => profileViewingDataUrl && window.open(profileViewingDataUrl, "_blank", "noopener,noreferrer")} disabled={!profileViewingDataUrl}
                                        className="rounded-lg border border-[color:var(--wf-border-strong)] px-3 py-2 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-50">Official profile JSON ↗</button>
                                </div>
                            </div>
                        </details>
                    </div>
                </div>
            )}
        </div>
    );
}
