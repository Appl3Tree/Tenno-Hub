import { SY, getSyndicateDisplayName } from "../ids/syndicateIds";
import { PR } from "../ids/prereqIds";
import type { SyndicateState } from "../types";
import type { AccountObservations } from "../account/profileObservations";
import { getDailyAllowanceProgress } from "../account/dailyAllowances";
import { canShowTauSyndicate } from "../syndicates/visibility";
import { WORLD_STATE_MAX_AGE_MS } from "../../lib/worldStateFreshness";
import {
    getCurrentOrNextVoidTrader,
    getCurrentWorldAlerts,
    getWorldStateFeedStatus,
    isWorldStateEntryActive,
    type WorldStateData,
} from "../../lib/worldStateCache";

export type SessionBudgetMinutes = 15 | 30 | 60 | 90 | 120;

export const SESSION_BUDGET_OPTIONS: readonly SessionBudgetMinutes[] = [15, 30, 60, 90, 120] as const;

export type SessionPlanSourceKind = "live" | "prediction" | "local";
export type SessionPlanCategory = "world-state" | "syndicates" | "farming";
export type SessionJumpHash = "#/world-state" | "#/syndicates" | "#/farming" | "#/star-chart";
export type WorldStateFeedSummaryKind = "live" | "official-fallback" | "degraded" | "offline";

export interface SessionPlanBlock {
    id: string;
    category: SessionPlanCategory;
    sourceKind: SessionPlanSourceKind;
    sourceLabel: string;
    title: string;
    detail: string;
    minutes: number;
    jumpHash: SessionJumpHash;
    jumpLabel: string;
    expiresInMinutes?: number;
    standingAllocation?: number;
    unverifiedRankGate?: boolean;
    rankGateNote?: string;
}

export interface ResetWindowInfo {
    nextResetMs: number;
    nextResetIso: string;
    remainingMinutes: number;
    isPrediction: false;
    localClockLabel: string;
    utcLabel: string;
}

export interface NextResetWindows {
    daily: ResetWindowInfo;
    weekly: ResetWindowInfo;
}

export interface SessionFarmingSourceInput {
    sourceId: string;
    sourceLabel: string;
    goalCount: number;
    itemCount: number;
    jumpHash?: SessionJumpHash;
}

export interface SessionTimePlanInput {
    budgetMinutes: SessionBudgetMinutes;
    nowMs: number;
    masteryRank: number | null;
    worldState: WorldStateData | null;
    worldStateError?: string | null;
    worldStateFetchedAt?: number | null;
    syndicates: readonly SyndicateState[];
    activeGoalCount: number;
    topFarmingSources?: readonly SessionFarmingSourceInput[];
    completedPrereqs?: Readonly<Record<string, boolean>>;
    spoilerProtection?: boolean;
    accountObservations?: AccountObservations;
    includeWorldState?: boolean;
    includeSyndicates?: boolean;
    includeFarming?: boolean;
    locale?: string;
    timeZone?: string;
}

export interface SessionTimePlanResult {
    budgetMinutes: SessionBudgetMinutes;
    allocatedMinutes: number;
    remainingMinutes: number;
    dailyStandingCap: number;
    isMasteryRankEstimated: boolean;
    resets: NextResetWindows;
    blocks: SessionPlanBlock[];
    hasLiveWorldState: boolean;
    worldStateFeedStatus: WorldStateFeedSummaryKind;
    worldStateFeedLabel: string;
}

export interface SessionPlannerPrefs {
    budgetMinutes: SessionBudgetMinutes;
    includeWorldState: boolean;
    includeSyndicates: boolean;
    includeFarming: boolean;
}

export const SESSION_PLANNER_STORAGE_KEY = "tnh.sessionPlanner.v1";

export const DEFAULT_SESSION_PLANNER_PREFS: SessionPlannerPrefs = {
    budgetMinutes: 30,
    includeWorldState: true,
    includeSyndicates: true,
    includeFarming: true,
};

export const UNVERIFIED_RANK_GATE_LABEL = "Unverified upstream rank gate";

const PRIMARY_RELAY_FACTION_IDS = new Set<string>([
    SY.STEEL_MERIDIAN,
    SY.ARBITERS_OF_HEXIS,
    SY.CEPHALON_SUDA,
    SY.THE_PERRIN_SEQUENCE,
    SY.NEW_LOKA,
    SY.RED_VEIL,
]);

const NON_DAILY_STANDING_SYNDICATE_IDS = new Set<string>([
    SY.KAHLS_GARRISON,
    SY.NIGHTCAP,
    SY.NIGHTWAVE,
    SY.OPERATIONAL_SUPPLY,
]);

/**
 * Tau syndicates have verified max rank 5 in accountRegistry / tau vendor entries,
 * but their daily allowance keys (DailyAffiliationTaufornax, DailyAffiliationGlaive)
 * are excluded from the MR daily standing cap formula (NON_STANDING_CAP_ALLOWANCE_KEYS),
 * and their vendor offering rank gates remain unverified upstream (WF-006).
 */
const TAU_SYNDICATE_IDS = new Set<string>([
    SY.FORNAX_ALLIANCE,
    SY.CLEAVING_GLAIVE,
]);

const VERIFIED_MR_CAP_MAX_RANK: Readonly<Record<string, number>> = {
    [SY.STEEL_MERIDIAN]: 5,
    [SY.ARBITERS_OF_HEXIS]: 5,
    [SY.CEPHALON_SUDA]: 5,
    [SY.THE_PERRIN_SEQUENCE]: 5,
    [SY.NEW_LOKA]: 5,
    [SY.RED_VEIL]: 5,
    [SY.OSTRON]: 5,
    [SY.THE_QUILLS]: 5,
    [SY.SOLARIS_UNITED]: 5,
    [SY.VOX_SOLARIS]: 5,
    [SY.VENTKIDS]: 5,
    [SY.ENTRATI]: 5,
    [SY.CAVIA]: 5,
    [SY.NECRALOID]: 3,
    [SY.THE_HOLDFASTS]: 5,
    [SY.THE_HEX]: 5,
    [SY.CONCLAVE]: 5,
    [SY.CEPHALON_SIMARIS]: 0,
};

const SYNDICATE_ALLOWANCE_KEY: Readonly<Record<string, string>> = {
    [SY.STEEL_MERIDIAN]: "DailyAffiliation",
    [SY.ARBITERS_OF_HEXIS]: "DailyAffiliation",
    [SY.CEPHALON_SUDA]: "DailyAffiliation",
    [SY.THE_PERRIN_SEQUENCE]: "DailyAffiliation",
    [SY.NEW_LOKA]: "DailyAffiliation",
    [SY.RED_VEIL]: "DailyAffiliation",
    [SY.OSTRON]: "DailyAffiliationCetus",
    [SY.THE_QUILLS]: "DailyAffiliationQuills",
    [SY.SOLARIS_UNITED]: "DailyAffiliationSolaris",
    [SY.VENTKIDS]: "DailyAffiliationVentkids",
    [SY.VOX_SOLARIS]: "DailyAffiliationVox",
    [SY.ENTRATI]: "DailyAffiliationEntrati",
    [SY.NECRALOID]: "DailyAffiliationNecraloid",
    [SY.THE_HOLDFASTS]: "DailyAffiliationZariman",
    [SY.CAVIA]: "DailyAffiliationCavia",
    [SY.THE_HEX]: "DailyAffiliationHex",
    [SY.CEPHALON_SIMARIS]: "DailyAffiliationLibrary",
    [SY.CONCLAVE]: "DailyAffiliationPvp",
};

/** Spoiler-sensitive hub unlock prerequisites checked while spoilerProtection is enabled. */
const SYNDICATE_SPOILER_PREREQ: Readonly<Record<string, string>> = {
    [SY.THE_QUILLS]: PR.WAR_WITHIN,
    [SY.VOX_SOLARIS]: PR.WAR_WITHIN,
    [SY.NECRALOID]: PR.WAR_WITHIN,
    [SY.THE_HOLDFASTS]: PR.ANGELS_ZARIMAN,
    [SY.CAVIA]: PR.WHISPERS_WALL,
    [SY.THE_HEX]: PR.THE_HEX,
};

/**
 * Authoritative Warframe daily standing cap formula:
 * 16,000 base + 500 × Mastery Rank (including Legendary Ranks: LR 4 = MR 34).
 */
export function computeDailyStandingCap(masteryRank: number | null | undefined): number {
    const safeMr =
        typeof masteryRank === "number" && Number.isFinite(masteryRank)
            ? Math.max(0, Math.floor(masteryRank))
            : 0;
    return 16_000 + safeMr * 500;
}

export function hasUnverifiedRankGate(syndicateId: string): boolean {
    if (TAU_SYNDICATE_IDS.has(syndicateId)) return true;
    if (NON_DAILY_STANDING_SYNDICATE_IDS.has(syndicateId)) return false;
    return !(syndicateId in VERIFIED_MR_CAP_MAX_RANK);
}

function formatLocalClockLabel(
    targetMs: number,
    includeWeekday: boolean,
    options?: { locale?: string; timeZone?: string },
): string {
    try {
        const formatter = new Intl.DateTimeFormat(options?.locale, {
            ...(includeWeekday ? { weekday: "short" } : {}),
            hour: "numeric",
            minute: "2-digit",
            ...(options?.timeZone ? { timeZone: options.timeZone } : {}),
        });
        return formatter.format(new Date(targetMs));
    } catch {
        const d = new Date(targetMs);
        const hh = String(d.getUTCHours()).padStart(2, "0");
        const mm = String(d.getUTCMinutes()).padStart(2, "0");
        return includeWeekday ? `Mon ${hh}:${mm} UTC` : `${hh}:${mm} UTC`;
    }
}

export function formatMinutesCompact(totalMinutes: number): string {
    const safe = Math.max(0, Math.round(totalMinutes));
    const days = Math.floor(safe / (24 * 60));
    const hours = Math.floor((safe % (24 * 60)) / 60);
    const mins = safe % 60;
    if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
    if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
    return `${mins}m`;
}

/**
 * Computes exact next UTC daily reset (00:00 UTC) and weekly reset (Monday 00:00 UTC).
 * Both are authoritative game schedules (`isPrediction: false`).
 */
export function computeNextResetWindows(
    nowMs: number,
    options?: { locale?: string; timeZone?: string },
): NextResetWindows {
    const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    const nowDate = new Date(safeNow);
    const year = nowDate.getUTCFullYear();
    const month = nowDate.getUTCMonth();
    const dayOfMonth = nowDate.getUTCDate();
    const dayOfWeek = nowDate.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat

    const nextDailyMs = Date.UTC(year, month, dayOfMonth + 1, 0, 0, 0, 0);
    const daysUntilNextMonday = ((8 - dayOfWeek) % 7) || 7;
    const nextWeeklyMs = Date.UTC(year, month, dayOfMonth + daysUntilNextMonday, 0, 0, 0, 0);

    const dailyRemainingMinutes = Math.max(0, Math.ceil((nextDailyMs - safeNow) / 60_000));
    const weeklyRemainingMinutes = Math.max(0, Math.ceil((nextWeeklyMs - safeNow) / 60_000));

    return {
        daily: {
            nextResetMs: nextDailyMs,
            nextResetIso: new Date(nextDailyMs).toISOString(),
            remainingMinutes: dailyRemainingMinutes,
            isPrediction: false,
            localClockLabel: formatLocalClockLabel(nextDailyMs, false, options),
            utcLabel: "00:00 UTC",
        },
        weekly: {
            nextResetMs: nextWeeklyMs,
            nextResetIso: new Date(nextWeeklyMs).toISOString(),
            remainingMinutes: weeklyRemainingMinutes,
            isPrediction: false,
            localClockLabel: formatLocalClockLabel(nextWeeklyMs, true, options),
            utcLabel: "Mon 00:00 UTC",
        },
    };
}

const COMMUNITY_CLOCK_SKEW_MS = 60 * 1000;

function minutesUntilIso(expiryIso: string | undefined, nowMs: number): number | undefined {
    if (!expiryIso) return undefined;
    const parsed = Date.parse(expiryIso);
    if (!Number.isFinite(parsed) || parsed <= nowMs) return undefined;
    return Math.max(1, Math.ceil((parsed - nowMs) / 60_000));
}

interface LiveWorldStateCoverage {
    alertsLive: boolean;
    fissuresLive: boolean;
    voidStormsLive: boolean;
    communityLive: boolean;
    feedStatus: WorldStateFeedSummaryKind;
    feedLabel: string;
}

function getLiveWorldStateCoverage(
    ws: WorldStateData | null,
    nowMs: number,
    error: string | null,
    fetchedAt: number | null | undefined,
): LiveWorldStateCoverage {
    const offline: LiveWorldStateCoverage = {
        alertsLive: false,
        fissuresLive: false,
        voidStormsLive: false,
        communityLive: false,
        feedStatus: "offline",
        feedLabel: "Offline schedule",
    };
    if (!ws) return offline;

    if (fetchedAt !== undefined && fetchedAt !== null) {
        const fetchAge = nowMs - fetchedAt;
        if (!Number.isFinite(fetchedAt) || fetchAge < -COMMUNITY_CLOCK_SKEW_MS || fetchAge > WORLD_STATE_MAX_AGE_MS) {
            return { ...offline, feedLabel: "Stale snapshot" };
        }
    }

    const status = getWorldStateFeedStatus(ws, error, nowMs);
    if (status.kind === "stale" || status.kind === "loading") {
        return { ...offline, feedLabel: status.kind === "stale" ? "Stale snapshot" : "Offline schedule" };
    }

    // During official fallback, retained community rows (Sortie, Archon, Baro) are saved reference data, not live.
    if (ws.officialFallback) {
        const isFreshOfficial = status.kind === "official";
        if (!isFreshOfficial) return { ...offline, feedLabel: "Stale snapshot" };
        return {
            alertsLive: Boolean(ws.officialFallback.hasAlerts),
            fissuresLive: Boolean(ws.officialFallback.hasFissures),
            voidStormsLive: Boolean(ws.officialFallback.hasVoidStorms),
            communityLive: false,
            feedStatus: "official-fallback",
            feedLabel: "DE official fallback",
        };
    }

    const missingFields = new Set(ws.feed?.missingCommunityFields ?? []);
    const communityTs = Date.parse(ws.apiTimestamp);
    const communityAge = nowMs - communityTs;
    const communityFresh = Number.isFinite(communityTs)
        && communityAge >= -COMMUNITY_CLOCK_SKEW_MS
        && communityAge <= WORLD_STATE_MAX_AGE_MS;

    const alertsOfficial = ws.feed?.alertsSource === "official"
        || Boolean(!ws.feed && ws.alertsApiTimestamp && ws.alertsApiTimestamp !== ws.apiTimestamp);
    const alertsLive = (status.kind === "official" && alertsOfficial) || (communityFresh && !missingFields.has("alerts"));
    const fissuresLive = communityFresh && !missingFields.has("fissures");

    let feedStatus: WorldStateFeedSummaryKind;
    let feedLabel: string;
    if (status.kind === "live" || status.kind === "recovered") {
        feedStatus = "live";
        feedLabel = "Live World State";
    } else if (status.kind === "official") {
        feedStatus = "official-fallback";
        feedLabel = "DE official fallback";
    } else {
        feedStatus = "degraded";
        feedLabel = "Degraded snapshot";
    }

    return {
        alertsLive,
        fissuresLive,
        voidStormsLive: fissuresLive,
        communityLive: communityFresh,
        feedStatus,
        feedLabel,
    };
}

function isSyndicateVisibleForPlayer(
    syndicateId: string,
    spoilerProtection: boolean,
    completedPrereqs: Readonly<Record<string, boolean>>,
    accountObservations: AccountObservations | undefined,
): boolean {
    if (!spoilerProtection) return true;
    if (TAU_SYNDICATE_IDS.has(syndicateId)) {
        const affiliations = accountObservations?.affiliations;
        if (canShowTauSyndicate(syndicateId, Boolean(completedPrereqs[PR.TAU_QUEST]), affiliations)) {
            return true;
        }
        return Boolean(
            affiliations?.some(
                (row) => row.syndicateId === syndicateId && (row.rank !== undefined || row.rawStanding !== undefined),
            ),
        );
    }
    const prereqId = SYNDICATE_SPOILER_PREREQ[syndicateId];
    if (prereqId && !completedPrereqs[prereqId]) return false;
    return true;
}

function isSyndicateEligibleForPlan(syndicate: SyndicateState): boolean {
    if (NON_DAILY_STANDING_SYNDICATE_IDS.has(syndicate.id)) return false;
    if (TAU_SYNDICATE_IDS.has(syndicate.id)) {
        // Max rank 5 is verified for Tau syndicates; exclude already-maxed rank 5.
        return (syndicate.rank ?? 0) < 5;
    }
    if (!(syndicate.id in VERIFIED_MR_CAP_MAX_RANK)) {
        // Unknown syndicate: never fabricate MR standing cap, but allow unverified progression note.
        return true;
    }
    const verifiedMax = VERIFIED_MR_CAP_MAX_RANK[syndicate.id];
    if (verifiedMax === 0) return true; // Rankless standing vendor (e.g., Simaris)
    return (syndicate.rank ?? 0) < verifiedMax;
}

interface LiveWorldStateCandidate {
    block: Omit<SessionPlanBlock, "minutes">;
    expiresInMinutes: number;
    idealMinutes: number;
    minMinutes: number;
    flexible: boolean;
    priority: number;
}

export function buildSessionTimePlan(input: SessionTimePlanInput): SessionTimePlanResult {
    const budgetMinutes = SESSION_BUDGET_OPTIONS.includes(input.budgetMinutes)
        ? input.budgetMinutes
        : 30;
    const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const isMasteryRankEstimated = input.masteryRank === null || !Number.isFinite(input.masteryRank);
    const dailyStandingCap = computeDailyStandingCap(input.masteryRank);
    const resets = computeNextResetWindows(nowMs, {
        locale: input.locale,
        timeZone: input.timeZone,
    });

    const spoilerProtection = input.spoilerProtection !== false;
    const completedPrereqs = input.completedPrereqs ?? {};
    const includeWorldState = input.includeWorldState !== false;
    const includeSyndicates = input.includeSyndicates !== false;
    const includeFarming = input.includeFarming !== false;

    const blocks: SessionPlanBlock[] = [];
    let allocatedMinutes = 0;

    const remaining = () => Math.max(0, budgetMinutes - allocatedMinutes);

    const pushFixed = (block: SessionPlanBlock, maxWindowMinutes?: number): boolean => {
        const cap = maxWindowMinutes !== undefined ? Math.min(remaining(), maxWindowMinutes) : remaining();
        if (block.minutes <= 0 || block.minutes > cap) return false;
        blocks.push(block);
        allocatedMinutes += block.minutes;
        return true;
    };

    const pushFlexible = (
        block: Omit<SessionPlanBlock, "minutes">,
        idealMinutes: number,
        minMinutes: number,
        maxWindowMinutes?: number,
    ): boolean => {
        const cap = maxWindowMinutes !== undefined ? Math.min(remaining(), maxWindowMinutes) : remaining();
        if (cap < minMinutes) return false;
        const minutes = Math.min(idealMinutes, cap);
        blocks.push({ ...block, minutes });
        allocatedMinutes += minutes;
        return true;
    };

    const ws = input.worldState;
    const coverage = getLiveWorldStateCoverage(
        ws,
        nowMs,
        input.worldStateError ?? null,
        input.worldStateFetchedAt,
    );
    const hasLiveWorldState = coverage.alertsLive || coverage.fissuresLive || coverage.voidStormsLive || coverage.communityLive;

    // ── Priority 1: Live Expiring World State Windows (sorted by earliest expiry & bounded) ──
    if (includeWorldState) {
        if (ws && hasLiveWorldState) {
            const liveCandidates: LiveWorldStateCandidate[] = [];
            let baroPredictionBlock: SessionPlanBlock | null = null;

            // 1a. Active Alerts (fresh source + valid future expiry required)
            if (coverage.alertsLive) {
                const activeAlerts = getCurrentWorldAlerts(ws.alerts ?? [], nowMs)
                    .filter((alert) => minutesUntilIso(alert.expiry, nowMs) !== undefined);
                if (activeAlerts.length > 0) {
                    const soonest = activeAlerts[0];
                    const expiresIn = minutesUntilIso(soonest.expiry, nowMs)!;
                    const rewardText = soonest.reward || soonest.description || "Limited-time alert reward";
                    liveCandidates.push({
                        block: {
                            id: `ws-alert-${soonest.id}`,
                            category: "world-state",
                            sourceKind: "live",
                            sourceLabel: "Live API window",
                            title: activeAlerts.length > 1
                                ? `Clear urgent Alert (+${activeAlerts.length - 1} more)`
                                : `Clear Alert: ${soonest.node || soonest.missionType || "Active Alert"}`,
                            detail: `${rewardText} · expires in ${formatMinutesCompact(expiresIn)}.`,
                            jumpHash: "#/world-state",
                            jumpLabel: "Open World State",
                            expiresInMinutes: expiresIn,
                        },
                        expiresInMinutes: expiresIn,
                        idealMinutes: 10,
                        minMinutes: 5,
                        flexible: true,
                        priority: 1,
                    });
                }
            }

            // 1b. Void Trader, Sortie, Archon Hunt (fresh community source + progression gates + future expiry)
            if (coverage.communityLive) {
                const traders = ws.voidTraders && ws.voidTraders.length > 0
                    ? ws.voidTraders
                    : (ws.voidTrader ? [ws.voidTrader] : []);
                const baroWindow = getCurrentOrNextVoidTrader(traders, nowMs);
                const baroExpiresIn = baroWindow?.active && baroWindow.timeLeftMs !== null && baroWindow.timeLeftMs > 0
                    ? Math.max(1, Math.ceil(baroWindow.timeLeftMs / 60_000))
                    : (baroWindow?.active ? minutesUntilIso(baroWindow.trader.expiry, nowMs) : undefined);
                if (baroWindow?.active && baroExpiresIn !== undefined) {
                    liveCandidates.push({
                        block: {
                            id: "ws-baro-live",
                            category: "world-state",
                            sourceKind: "live",
                            sourceLabel: "Live API window",
                            title: `Check ${baroWindow.trader.character || "Baro Ki'Teer"} at ${baroWindow.trader.location || "Relay"}`,
                            detail: `Live Relay visit · departs in ${formatMinutesCompact(baroExpiresIn)}.`,
                            jumpHash: "#/world-state",
                            jumpLabel: "Open World State",
                            expiresInMinutes: baroExpiresIn,
                        },
                        expiresInMinutes: baroExpiresIn,
                        idealMinutes: 5,
                        minMinutes: 5,
                        flexible: false,
                        priority: 2,
                    });
                } else if (baroWindow && !baroWindow.active && baroWindow.timeUntilMs !== null && baroWindow.timeUntilMs > 0) {
                    const arrivesInMinutes = Math.max(1, Math.ceil(baroWindow.timeUntilMs / 60_000));
                    baroPredictionBlock = {
                        id: "ws-baro-prediction",
                        category: "world-state",
                        sourceKind: "prediction",
                        sourceLabel: "Prediction",
                        title: "Prep Ducats for next Void Trader visit",
                        detail: `Scheduled arrival in ~${formatMinutesCompact(arrivesInMinutes)}. Inventory is not guaranteed until Baro lands.`,
                        minutes: 5,
                        jumpHash: "#/world-state",
                        jumpLabel: "Open World State",
                    };
                }

                // 1c. Active Sortie (gated on PR.ACTIVITY_SORTIES while spoilerProtection is on)
                const canShowSortie = !spoilerProtection || Boolean(completedPrereqs[PR.ACTIVITY_SORTIES]);
                if (canShowSortie && ws.sortie && isWorldStateEntryActive(ws.sortie, nowMs)) {
                    const expiresIn = minutesUntilIso(ws.sortie.expiry, nowMs);
                    if (expiresIn !== undefined && (expiresIn <= 360 || budgetMinutes >= 30)) {
                        liveCandidates.push({
                            block: {
                                id: "ws-sortie-live",
                                category: "world-state",
                                sourceKind: "live",
                                sourceLabel: "Live API window",
                                title: `Daily Sortie (${ws.sortie.boss || ws.sortie.faction || "3 missions"})`,
                                detail: `3-stage daily rotation · resets in ${formatMinutesCompact(expiresIn)}.`,
                                jumpHash: "#/world-state",
                                jumpLabel: "Open World State",
                                expiresInMinutes: expiresIn,
                            },
                            expiresInMinutes: expiresIn,
                            idealMinutes: 15,
                            minMinutes: 15,
                            flexible: false,
                            priority: 3,
                        });
                    }
                }

                // 1d. Active Archon Hunt (gated on PR.VEILBREAKER while spoilerProtection is on)
                const canShowArchon = !spoilerProtection || Boolean(completedPrereqs[PR.VEILBREAKER]);
                if (canShowArchon && ws.archonHunt && isWorldStateEntryActive(ws.archonHunt, nowMs)) {
                    const expiresIn = minutesUntilIso(ws.archonHunt.expiry, nowMs);
                    if (expiresIn !== undefined && (expiresIn <= 24 * 60 || budgetMinutes >= 60)) {
                        liveCandidates.push({
                            block: {
                                id: "ws-archon-live",
                                category: "world-state",
                                sourceKind: "live",
                                sourceLabel: "Live API window",
                                title: `Weekly Archon Hunt (${ws.archonHunt.boss || "Archon"})`,
                                detail: `Weekly Archon Shard rotation · resets in ${formatMinutesCompact(expiresIn)}.`,
                                jumpHash: "#/world-state",
                                jumpLabel: "Open World State",
                                expiresInMinutes: expiresIn,
                            },
                            expiresInMinutes: expiresIn,
                            idealMinutes: 20,
                            minMinutes: 20,
                            flexible: false,
                            priority: 4,
                        });
                    }
                }
            }

            // 1e. Active Void Fissures (gated on Void Storms / Steel Path prereqs while spoilerProtection is on)
            if (coverage.fissuresLive || coverage.voidStormsLive) {
                const canShowStorms = !spoilerProtection || Boolean(completedPrereqs[PR.ACTIVITY_VOID_STORMS]);
                const canShowSteelPath = !spoilerProtection || Boolean(completedPrereqs[PR.ACTIVITY_STEEL_PATH]);
                const activeFissures = (ws.fissures ?? [])
                    .filter((fissure) => {
                        if (fissure.isStorm && (!coverage.voidStormsLive || !canShowStorms)) return false;
                        if (!fissure.isStorm && !coverage.fissuresLive) return false;
                        if (fissure.isHard && !canShowSteelPath) return false;
                        return isWorldStateEntryActive(fissure, nowMs) && minutesUntilIso(fissure.expiry, nowMs) !== undefined;
                    })
                    .sort((a, b) => Date.parse(a.expiry) - Date.parse(b.expiry));
                if (activeFissures.length > 0) {
                    const soonestFissure = activeFissures[0];
                    const expiresIn = minutesUntilIso(soonestFissure.expiry, nowMs)!;
                    liveCandidates.push({
                        block: {
                            id: `ws-fissure-${soonestFissure.id}`,
                            category: "world-state",
                            sourceKind: "live",
                            sourceLabel: "Live API window",
                            title: `${soonestFissure.tier || "Void"} Fissure · ${soonestFissure.missionType || "Mission"}`,
                            detail: `${soonestFissure.node || "Active node"} (${activeFissures.length} active) · expires in ${formatMinutesCompact(expiresIn)}.`,
                            jumpHash: "#/world-state",
                            jumpLabel: "Open World State",
                            expiresInMinutes: expiresIn,
                        },
                        expiresInMinutes: expiresIn,
                        idealMinutes: 10,
                        minMinutes: 5,
                        flexible: true,
                        priority: 5,
                    });
                }
            }

            // Sort live World State candidates by earliest expiry first, then priority
            liveCandidates.sort((a, b) => a.expiresInMinutes - b.expiresInMinutes || a.priority - b.priority);

            for (const candidate of liveCandidates) {
                const windowLeft = candidate.expiresInMinutes - allocatedMinutes;
                if (windowLeft <= 0) continue;
                if (candidate.flexible) {
                    pushFlexible(candidate.block, candidate.idealMinutes, candidate.minMinutes, windowLeft);
                } else {
                    pushFixed({ ...candidate.block, minutes: candidate.idealMinutes }, windowLeft);
                }
            }

            if (baroPredictionBlock) {
                pushFixed(baroPredictionBlock);
            }
        } else {
            // Graceful offline or stale-cache fallback — explicitly tagged as Scheduled reset / Prediction, never Live
            pushFixed({
                id: "ws-offline-reset",
                category: "world-state",
                sourceKind: "prediction",
                sourceLabel: "Scheduled reset",
                title: ws ? "World State snapshot stale — plan around UTC resets" : "World State offline — plan around UTC resets",
                detail: `${ws ? "Saved World State snapshot is out of date." : "Live API feed unavailable."} Daily reset in ${formatMinutesCompact(resets.daily.remainingMinutes)} (${resets.daily.localClockLabel} local / ${resets.daily.utcLabel}).`,
                minutes: 5,
                jumpHash: "#/world-state",
                jumpLabel: "Open World State",
            });
        }
    }

    // ── Priority 2: Daily Standing Cap Allocation (bounded by pre-reset remaining minutes) ──
    const preResetWindow = () => Math.max(0, resets.daily.remainingMinutes - allocatedMinutes);

    if (includeSyndicates && remaining() >= 5 && preResetWindow() >= 5) {
        const freshAllowances = new Map(
            getDailyAllowanceProgress(input.accountObservations, input.masteryRank, new Date(nowMs))
                .filter((row) => !row.stale)
                .map((row) => [row.key, row]),
        );

        const visibleEligible = input.syndicates.filter(
            (syn) =>
                isSyndicateVisibleForPlayer(syn.id, spoilerProtection, completedPrereqs, input.accountObservations)
                && isSyndicateEligibleForPlan(syn),
        );

        // Primary Relay factions share one daily cap bucket; require pledged === true before naming one
        const primaryEligible = visibleEligible.filter((s) => PRIMARY_RELAY_FACTION_IDS.has(s.id));
        const pledgedPrimary = primaryEligible.find((s) => s.pledged === true);
        const needsRelayPledgePrompt = !pledgedPrimary && primaryEligible.length > 0;
        const relayAllowance = freshAllowances.get("DailyAffiliation");
        const relayCappedOut = relayAllowance !== undefined && relayAllowance.remaining === 0;

        const nonPrimaryEligible = visibleEligible.filter((s) => {
            if (PRIMARY_RELAY_FACTION_IDS.has(s.id)) return false;
            const allowanceKey = SYNDICATE_ALLOWANCE_KEY[s.id];
            if (allowanceKey) {
                const allowance = freshAllowances.get(allowanceKey);
                if (allowance && allowance.remaining === 0) return false;
            }
            return true;
        });

        const maxSyndicateBlocks = budgetMinutes >= 90 ? 3 : budgetMinutes >= 60 ? 2 : 1;
        let scheduledSyndicates = 0;

        // 2a. Primary Relay faction slot (pledged faction OR generic pledge prompt)
        if (!relayCappedOut && scheduledSyndicates < maxSyndicateBlocks && preResetWindow() >= 5) {
            const relayGain = relayAllowance ? Math.min(dailyStandingCap, relayAllowance.remaining) : dailyStandingCap;
            if (pledgedPrimary) {
                const displayName = pledgedPrimary.name || getSyndicateDisplayName(pledgedPrimary.id);
                const ceilingNote = pledgedPrimary.standingCap !== undefined
                    && pledgedPrimary.standing !== undefined
                    && pledgedPrimary.standingKnown !== false
                    ? ` · ${Math.max(0, pledgedPrimary.standingCap - Math.max(0, pledgedPrimary.standing)).toLocaleString()} to rank cap`
                    : "";
                if (pushFlexible(
                    {
                        id: `syn-${pledgedPrimary.id}`,
                        category: "syndicates",
                        sourceKind: "local",
                        sourceLabel: "Daily standing",
                        title: `Cap ${displayName} (+${relayGain.toLocaleString()})`,
                        detail: `Rank ${pledgedPrimary.rank ?? 0} / 5${ceilingNote} · ${relayGain.toLocaleString()} shared Relay cap before ${resets.daily.localClockLabel} (${resets.daily.utcLabel}).`,
                        jumpHash: "#/syndicates",
                        jumpLabel: "Open Syndicates",
                        standingAllocation: relayGain,
                    },
                    15,
                    5,
                    preResetWindow(),
                )) {
                    scheduledSyndicates += 1;
                }
            } else if (needsRelayPledgePrompt) {
                if (pushFlexible(
                    {
                        id: "syn-relay-pledge",
                        category: "syndicates",
                        sourceKind: "local",
                        sourceLabel: "Daily standing",
                        title: `Pledge a Relay Syndicate (+${relayGain.toLocaleString()})`,
                        detail: `No active Relay pledge selected · ${relayGain.toLocaleString()} shared Relay cap available before ${resets.daily.localClockLabel} (${resets.daily.utcLabel}).`,
                        jumpHash: "#/syndicates",
                        jumpLabel: "Open Syndicates",
                        standingAllocation: relayGain,
                    },
                    10,
                    5,
                    preResetWindow(),
                )) {
                    scheduledSyndicates += 1;
                }
            }
        }

        // 2b. Non-primary syndicates (Hubs, Open Worlds, and visible Tau/Unknown without unsupported MR cap)
        for (const syn of nonPrimaryEligible) {
            if (scheduledSyndicates >= maxSyndicateBlocks || preResetWindow() < 5) break;
            const displayName = syn.name || getSyndicateDisplayName(syn.id);
            const isTau = TAU_SYNDICATE_IDS.has(syn.id);
            const isVerifiedMrCap = syn.id in VERIFIED_MR_CAP_MAX_RANK;

            if (isTau || !isVerifiedMrCap) {
                // WF-006 + NON_STANDING_CAP_ALLOWANCE_KEYS: never emit MR dailyStandingCap entitlement
                const rankText = isTau ? `Rank ${syn.rank ?? 0} / 5` : `Rank ${syn.rank ?? 0}`;
                const gateText = isTau
                    ? `Vendor offering gates: ${UNVERIFIED_RANK_GATE_LABEL}`
                    : UNVERIFIED_RANK_GATE_LABEL;
                if (pushFlexible(
                    {
                        id: `syn-${syn.id}`,
                        category: "syndicates",
                        sourceKind: "local",
                        sourceLabel: UNVERIFIED_RANK_GATE_LABEL,
                        title: `Progress ${displayName}`,
                        detail: `${rankText} · ${gateText}. Daily cap is separate from standard MR standing.`,
                        jumpHash: "#/syndicates",
                        jumpLabel: "Open Syndicates",
                        unverifiedRankGate: true,
                        rankGateNote: UNVERIFIED_RANK_GATE_LABEL,
                    },
                    15,
                    5,
                    preResetWindow(),
                )) {
                    scheduledSyndicates += 1;
                }
                continue;
            }

            const allowanceKey = SYNDICATE_ALLOWANCE_KEY[syn.id];
            const allowance = allowanceKey ? freshAllowances.get(allowanceKey) : undefined;
            const gain = allowance ? Math.min(dailyStandingCap, allowance.remaining) : dailyStandingCap;
            const verifiedMax = VERIFIED_MR_CAP_MAX_RANK[syn.id];
            const rankSummary = verifiedMax === 0 ? "Rankless standing vendor" : `Rank ${syn.rank ?? 0} / ${verifiedMax}`;
            const ceilingNote = verifiedMax > 0
                && syn.standingCap !== undefined
                && syn.standing !== undefined
                && syn.standingKnown !== false
                ? ` · ${Math.max(0, syn.standingCap - Math.max(0, syn.standing)).toLocaleString()} to rank cap`
                : "";

            if (pushFlexible(
                {
                    id: `syn-${syn.id}`,
                    category: "syndicates",
                    sourceKind: "local",
                    sourceLabel: "Daily standing",
                    title: `Cap ${displayName} (+${gain.toLocaleString()})`,
                    detail: `${rankSummary}${ceilingNote} · ${gain.toLocaleString()} daily standing before ${resets.daily.localClockLabel} (${resets.daily.utcLabel}).`,
                    jumpHash: "#/syndicates",
                    jumpLabel: "Open Syndicates",
                    standingAllocation: gain,
                },
                15,
                5,
                preResetWindow(),
            )) {
                scheduledSyndicates += 1;
            }
        }

        // 2c. Fresh guest with no tracked syndicates at all
        if (scheduledSyndicates === 0 && input.syndicates.length === 0 && preResetWindow() >= 5) {
            pushFlexible(
                {
                    id: "syn-daily-cap-general",
                    category: "syndicates",
                    sourceKind: "local",
                    sourceLabel: "Daily standing",
                    title: `Spend daily standing cap (${dailyStandingCap.toLocaleString()})`,
                    detail: `Track syndicates to allocate your ${dailyStandingCap.toLocaleString()} daily cap before ${resets.daily.localClockLabel} (${resets.daily.utcLabel}).`,
                    jumpHash: "#/syndicates",
                    jumpLabel: "Open Syndicates",
                    standingAllocation: dailyStandingCap,
                },
                10,
                5,
                preResetWindow(),
            );
        }
    }

    // ── Priority 3: Active Farming Planner Routes ────────────────────────────
    if (includeFarming && input.activeGoalCount > 0 && remaining() >= 5) {
        const routes = (input.topFarmingSources ?? []).slice(0, 3);
        if (routes.length > 0) {
            for (const route of routes) {
                if (remaining() < 5) break;
                const ideal = Math.max(10, Math.min(20, Math.floor(remaining() / Math.max(1, routes.length))));
                const goalWord = route.goalCount === 1 ? "goal" : "goals";
                const itemWord = route.itemCount === 1 ? "item" : "items";
                pushFlexible(
                    {
                        id: `farm-${route.sourceId}`,
                        category: "farming",
                        sourceKind: "local",
                        sourceLabel: "Farming route",
                        title: route.sourceLabel,
                        detail: `Advances ${route.goalCount} active ${goalWord} across ${route.itemCount} needed ${itemWord}.`,
                        jumpHash: route.jumpHash ?? "#/farming",
                        jumpLabel: route.jumpHash === "#/star-chart" ? "Open Star Chart" : "Open Farming Planner",
                    },
                    Math.max(ideal, 10),
                    5,
                );
            }
        } else {
            const goalWord = input.activeGoalCount === 1 ? "goal" : "goals";
            pushFlexible(
                {
                    id: "farm-active-goals",
                    category: "farming",
                    sourceKind: "local",
                    sourceLabel: "Farming route",
                    title: `Farm overlap routes (${input.activeGoalCount} active ${goalWord})`,
                    detail: "Focus remaining session time on highest-overlap Farming Planner missions.",
                    jumpHash: "#/farming",
                    jumpLabel: "Open Farming Planner",
                },
                Math.min(25, remaining()),
                5,
            );
        }
    }

    return {
        budgetMinutes,
        allocatedMinutes,
        remainingMinutes: Math.max(0, budgetMinutes - allocatedMinutes),
        dailyStandingCap,
        isMasteryRankEstimated,
        resets,
        blocks,
        hasLiveWorldState,
        worldStateFeedStatus: coverage.feedStatus,
        worldStateFeedLabel: coverage.feedLabel,
    };
}

// ── Local-only preference persistence (isolated with try/catch) ──────────────

export function loadSessionPlannerPrefs(): SessionPlannerPrefs {
    if (typeof window === "undefined") return { ...DEFAULT_SESSION_PLANNER_PREFS };
    try {
        const raw = window.localStorage.getItem(SESSION_PLANNER_STORAGE_KEY);
        if (!raw) return { ...DEFAULT_SESSION_PLANNER_PREFS };
        const parsed = JSON.parse(raw) as Partial<SessionPlannerPrefs> | null;
        if (!parsed || typeof parsed !== "object") return { ...DEFAULT_SESSION_PLANNER_PREFS };
        const budgetMinutes = SESSION_BUDGET_OPTIONS.includes(parsed.budgetMinutes as SessionBudgetMinutes)
            ? (parsed.budgetMinutes as SessionBudgetMinutes)
            : DEFAULT_SESSION_PLANNER_PREFS.budgetMinutes;
        return {
            budgetMinutes,
            includeWorldState: typeof parsed.includeWorldState === "boolean"
                ? parsed.includeWorldState
                : DEFAULT_SESSION_PLANNER_PREFS.includeWorldState,
            includeSyndicates: typeof parsed.includeSyndicates === "boolean"
                ? parsed.includeSyndicates
                : DEFAULT_SESSION_PLANNER_PREFS.includeSyndicates,
            includeFarming: typeof parsed.includeFarming === "boolean"
                ? parsed.includeFarming
                : DEFAULT_SESSION_PLANNER_PREFS.includeFarming,
        };
    } catch {
        return { ...DEFAULT_SESSION_PLANNER_PREFS };
    }
}

export function saveSessionPlannerPrefs(prefs: SessionPlannerPrefs): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(SESSION_PLANNER_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
        // Ignore storage quota or private-mode write errors.
    }
}

export function resetSessionPlannerPrefs(): SessionPlannerPrefs {
    if (typeof window !== "undefined") {
        try {
            window.localStorage.removeItem(SESSION_PLANNER_STORAGE_KEY);
        } catch {
            // Ignore storage errors.
        }
    }
    return { ...DEFAULT_SESSION_PLANNER_PREFS };
}
