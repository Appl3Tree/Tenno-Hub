import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SY } from "../../ids/syndicateIds";
import { PR } from "../../ids/prereqIds";
import type { SyndicateState } from "../../types";
import type { AccountObservations } from "../../account/profileObservations";
import type { WorldStateData } from "../../../lib/worldStateCache";
import {
    DEFAULT_SESSION_PLANNER_PREFS,
    SESSION_BUDGET_OPTIONS,
    SESSION_PLANNER_STORAGE_KEY,
    UNVERIFIED_RANK_GATE_LABEL,
    buildSessionTimePlan,
    computeDailyStandingCap,
    computeNextResetWindows,
    hasUnverifiedRankGate,
    loadSessionPlannerPrefs,
    resetSessionPlannerPrefs,
    saveSessionPlannerPrefs,
} from "../sessionTimePlanner";

function makeWorldStateFixture(nowMs: number, overrides: Partial<WorldStateData> = {}): WorldStateData {
    const iso = (offsetMinutes: number) => new Date(nowMs + offsetMinutes * 60_000).toISOString();
    return {
        apiTimestamp: new Date(nowMs).toISOString(),
        alertsApiTimestamp: new Date(nowMs).toISOString(),
        buildLabel: "test",
        alerts: [
            {
                id: "alert-1",
                description: "Gift of the Lotus",
                activation: iso(-30),
                expiry: iso(45),
                node: "E Prime (Earth)",
                missionType: "Exterminate",
                faction: "Grineer",
                reward: "Orokin Catalyst Blueprint",
                credits: 10000,
                items: ["Orokin Catalyst Blueprint"],
            },
        ],
        cetusCycle: null,
        vallisCycle: null,
        cambionCycle: null,
        zarimanCycle: null,
        earthCycle: null,
        duviriCycle: null,
        sortie: {
            boss: "Vay Hek",
            faction: "Grineer",
            factionKey: "Grineer",
            rewardPool: "Sortie Rewards",
            variants: [],
            activation: iso(-120),
            expiry: iso(180),
            expired: false,
        },
        archonHunt: {
            boss: "Archon Amar",
            faction: "Narmer",
            missions: [],
            expiry: iso(600),
            active: true,
        },
        fissures: [
            {
                id: "fis-1",
                node: "Hepit (Void)",
                nodeKey: "Hepit (Void)",
                missionType: "Capture",
                missionTypeKey: "Capture",
                enemyKey: "Orokin",
                tier: "Lith",
                tierNum: 1,
                activation: iso(-15),
                expiry: iso(35),
                eta: "35m",
                isStorm: false,
                isHard: false,
                enemy: "Orokin",
                expired: false,
            },
        ],
        nightwave: null,
        voidTrader: {
            active: true,
            character: "Baro Ki'Teer",
            location: "Larunda Relay (Mercury)",
            inventory: [],
            activation: iso(-60),
            expiry: iso(240),
            completed: false,
            schedule: [],
        },
        vaultTrader: null,
        events: [],
        invasions: [],
        steelPath: null,
        constructionProgress: null,
        dailyDeals: [],
        syndicateMissions: [],
        sentientOutposts: null,
        archimedeas: [],
        calendar: null,
        simaris: null,
        globalUpgrades: [],
        news: [],
        arbitration: null,
        kuva: [],
        persistentEnemies: [],
        darkSectors: [],
        flashSales: [],
        conclaveChallenges: [],
        descendia: null,
        descendiaRotation: null,
        clanWeeklyInitiative: null,
        faceoffBonus: null,
        kinepage: null,
        voidTraders: [
            {
                active: true,
                character: "Baro Ki'Teer",
                location: "Larunda Relay (Mercury)",
                inventory: [],
                activation: iso(-60),
                expiry: iso(240),
                completed: false,
                schedule: [],
            },
        ],
        ...overrides,
    };
}

describe("computeDailyStandingCap", () => {
    it("matches authoritative Warframe formula across MR 0, MR 10, MR 30, and LR 4", () => {
        expect(computeDailyStandingCap(0)).toBe(16_000);
        expect(computeDailyStandingCap(10)).toBe(21_000);
        expect(computeDailyStandingCap(30)).toBe(31_000);
        expect(computeDailyStandingCap(34)).toBe(33_000); // Legendary Rank 4 = MR 34
    });

    it("handles null, undefined, negative, and fractional values safely", () => {
        expect(computeDailyStandingCap(null)).toBe(16_000);
        expect(computeDailyStandingCap(undefined)).toBe(16_000);
        expect(computeDailyStandingCap(-5)).toBe(16_000);
        expect(computeDailyStandingCap(14.9)).toBe(23_000);
    });
});

describe("computeNextResetWindows", () => {
    it("computes weekday daily and weekly UTC resets accurately", () => {
        const nowMs = Date.UTC(2026, 5, 10, 12, 30, 0);
        const resets = computeNextResetWindows(nowMs, { locale: "en-US", timeZone: "UTC" });

        expect(resets.daily.isPrediction).toBe(false);
        expect(resets.weekly.isPrediction).toBe(false);
        expect(resets.daily.nextResetIso).toBe("2026-06-11T00:00:00.000Z");
        expect(resets.daily.remainingMinutes).toBe(11 * 60 + 30);
        expect(resets.weekly.nextResetIso).toBe("2026-06-15T00:00:00.000Z");
        expect(resets.weekly.remainingMinutes).toBe((4 * 24 + 11) * 60 + 30);
        expect(resets.daily.localClockLabel.length).toBeGreaterThan(0);
    });

    it("aligns daily and weekly reset on Sunday evening UTC", () => {
        const nowMs = Date.UTC(2026, 5, 14, 22, 15, 0);
        const resets = computeNextResetWindows(nowMs, { locale: "en-US", timeZone: "UTC" });

        expect(resets.daily.nextResetIso).toBe("2026-06-15T00:00:00.000Z");
        expect(resets.weekly.nextResetIso).toBe("2026-06-15T00:00:00.000Z");
        expect(resets.daily.remainingMinutes).toBe(105);
        expect(resets.weekly.remainingMinutes).toBe(105);
    });

    it("rolls forward a full day/week at the exact Monday 00:00 UTC boundary", () => {
        const nowMs = Date.UTC(2026, 5, 15, 0, 0, 0);
        const resets = computeNextResetWindows(nowMs, { locale: "en-US", timeZone: "UTC" });

        expect(resets.daily.nextResetIso).toBe("2026-06-16T00:00:00.000Z");
        expect(resets.daily.remainingMinutes).toBe(24 * 60);
        expect(resets.weekly.nextResetIso).toBe("2026-06-22T00:00:00.000Z");
        expect(resets.weekly.remainingMinutes).toBe(7 * 24 * 60);
    });
});

describe("buildSessionTimePlan", () => {
    const nowMs = Date.UTC(2026, 5, 10, 18, 0, 0);
    const fullPrereqs: Record<string, boolean> = {
        [PR.ACTIVITY_SORTIES]: true,
        [PR.VEILBREAKER]: true,
        [PR.ACTIVITY_VOID_STORMS]: true,
        [PR.ACTIVITY_STEEL_PATH]: true,
        [PR.WAR_WITHIN]: true,
        [PR.ANGELS_ZARIMAN]: true,
        [PR.WHISPERS_WALL]: true,
        [PR.THE_HEX]: true,
        [PR.TAU_QUEST]: true,
    };
    const sampleSyndicates: SyndicateState[] = [
        { id: SY.STEEL_MERIDIAN, name: "Steel Meridian", rank: 3, pledged: true },
        { id: SY.RED_VEIL, name: "Red Veil", rank: 2, pledged: false },
        { id: SY.OSTRON, name: "Ostron", rank: 5 }, // already maxed -> excluded
        { id: SY.THE_HOLDFASTS, name: "The Holdfasts", rank: 2 },
        { id: SY.CAVIA, name: "Cavia", rank: 1 },
    ];
    const sampleFarmingSources = [
        { sourceId: "data:node/zariman-exterminate", sourceLabel: "Halako Perimeter (Zariman)", goalCount: 3, itemCount: 5, jumpHash: "#/star-chart" as const },
        { sourceId: "data:relic/lith/k1", sourceLabel: "Lith K1 Relic", goalCount: 2, itemCount: 2, jumpHash: "#/farming" as const },
    ];

    it("strictly respects budgetMinutes across every budget option (15m to 120m)", () => {
        const ws = makeWorldStateFixture(nowMs);
        for (const budgetMinutes of SESSION_BUDGET_OPTIONS) {
            const plan = buildSessionTimePlan({
                budgetMinutes,
                nowMs,
                masteryRank: 20,
                worldState: ws,
                worldStateFetchedAt: nowMs,
                syndicates: sampleSyndicates,
                activeGoalCount: 4,
                topFarmingSources: sampleFarmingSources,
                completedPrereqs: fullPrereqs,
                spoilerProtection: true,
                locale: "en-US",
                timeZone: "UTC",
            });

            expect(plan.budgetMinutes).toBe(budgetMinutes);
            expect(plan.allocatedMinutes).toBeLessThanOrEqual(budgetMinutes);
            expect(plan.allocatedMinutes + plan.remainingMinutes).toBe(budgetMinutes);
            expect(plan.blocks.reduce((sum, b) => sum + b.minutes, 0)).toBe(plan.allocatedMinutes);
            expect(plan.dailyStandingCap).toBe(26_000);
            expect(plan.hasLiveWorldState).toBe(true);
            expect(plan.worldStateFeedStatus).toBe("live");
            expect(plan.worldStateFeedLabel).toBe("Live World State");
            expect(plan.blocks.some((b) => b.id === `syn-${SY.OSTRON}`)).toBe(false);
        }
    });

    it("tags live World State windows as live and absent Baro arrival as prediction", () => {
        const iso = (offsetMinutes: number) => new Date(nowMs + offsetMinutes * 60_000).toISOString();
        const wsWithAbsentBaro = makeWorldStateFixture(nowMs, {
            voidTrader: {
                active: false,
                character: "Baro Ki'Teer",
                location: "Orcus Relay (Pluto)",
                inventory: [],
                activation: iso(3 * 24 * 60),
                expiry: iso(5 * 24 * 60),
                completed: false,
                schedule: [],
            },
            voidTraders: [
                {
                    active: false,
                    character: "Baro Ki'Teer",
                    location: "Orcus Relay (Pluto)",
                    inventory: [],
                    activation: iso(3 * 24 * 60),
                    expiry: iso(5 * 24 * 60),
                    completed: false,
                    schedule: [],
                },
            ],
        });

        const plan = buildSessionTimePlan({
            budgetMinutes: 60,
            nowMs,
            masteryRank: 30,
            worldState: wsWithAbsentBaro,
            worldStateFetchedAt: nowMs,
            syndicates: sampleSyndicates,
            activeGoalCount: 2,
            topFarmingSources: sampleFarmingSources,
            completedPrereqs: fullPrereqs,
            spoilerProtection: true,
            locale: "en-US",
            timeZone: "UTC",
        });

        const alertBlock = plan.blocks.find((b) => b.id.startsWith("ws-alert-"));
        expect(alertBlock?.sourceKind).toBe("live");
        expect(alertBlock?.expiresInMinutes).toBe(45);

        const baroBlock = plan.blocks.find((b) => b.id === "ws-baro-prediction");
        expect(baroBlock?.sourceKind).toBe("prediction");
        expect(baroBlock?.sourceLabel).toBe("Prediction");
        expect(baroBlock?.detail.toLowerCase()).toContain("not guaranteed");
    });

    it("handles null worldState offline gracefully with a scheduled-reset prediction block", () => {
        const plan = buildSessionTimePlan({
            budgetMinutes: 30,
            nowMs,
            masteryRank: 10,
            worldState: null,
            syndicates: sampleSyndicates,
            activeGoalCount: 2,
            topFarmingSources: sampleFarmingSources,
            completedPrereqs: fullPrereqs,
            spoilerProtection: true,
            locale: "en-US",
            timeZone: "UTC",
        });

        expect(plan.hasLiveWorldState).toBe(false);
        expect(plan.worldStateFeedStatus).toBe("offline");
        expect(plan.allocatedMinutes).toBeLessThanOrEqual(30);
        const offlineBlock = plan.blocks.find((b) => b.id === "ws-offline-reset");
        expect(offlineBlock?.sourceKind).toBe("prediction");
        expect(offlineBlock?.sourceLabel).toBe("Scheduled reset");
        expect(plan.blocks.some((b) => b.sourceKind === "live")).toBe(false);
        expect(plan.blocks.some((b) => b.category === "syndicates")).toBe(true);
    });

    // ── P1.1: Spoiler & progression gating ───────────────────────────────────
    it("gates spoiler-sensitive World State and Syndicate blocks for guests with spoilerProtection enabled", () => {
        const iso = (offsetMinutes: number) => new Date(nowMs + offsetMinutes * 60_000).toISOString();
        const ws = makeWorldStateFixture(nowMs, {
            fissures: [
                {
                    id: "fis-storm",
                    node: "Sover Strait (Earth Proxima)",
                    nodeKey: "Sover Strait (Earth Proxima)",
                    missionType: "Skirmish",
                    missionTypeKey: "Skirmish",
                    enemyKey: "Grineer",
                    tier: "Lith",
                    tierNum: 1,
                    activation: iso(-10),
                    expiry: iso(20),
                    eta: "20m",
                    isStorm: true,
                    isHard: false,
                    enemy: "Grineer",
                    expired: false,
                },
                {
                    id: "fis-sp",
                    node: "Mot (Void)",
                    nodeKey: "Mot (Void)",
                    missionType: "Survival",
                    missionTypeKey: "Survival",
                    enemyKey: "Orokin",
                    tier: "Axi",
                    tierNum: 4,
                    activation: iso(-10),
                    expiry: iso(25),
                    eta: "25m",
                    isStorm: false,
                    isHard: true,
                    enemy: "Orokin",
                    expired: false,
                },
            ],
        });

        const spoilerSyndicates: SyndicateState[] = [
            { id: SY.THE_HOLDFASTS, name: "The Holdfasts", rank: 1 },
            { id: SY.CAVIA, name: "Cavia", rank: 1 },
            { id: SY.THE_HEX, name: "The Hex", rank: 1 },
            { id: SY.FORNAX_ALLIANCE, name: "Fornax Alliance", rank: 2 },
            { id: SY.OSTRON, name: "Ostron", rank: 2 },
        ];

        const guestPlan = buildSessionTimePlan({
            budgetMinutes: 120,
            nowMs,
            masteryRank: 5,
            worldState: ws,
            worldStateFetchedAt: nowMs,
            syndicates: spoilerSyndicates,
            activeGoalCount: 0,
            completedPrereqs: {},
            spoilerProtection: true,
            locale: "en-US",
            timeZone: "UTC",
        });

        expect(guestPlan.blocks.some((b) => b.id === "ws-sortie-live")).toBe(false);
        expect(guestPlan.blocks.some((b) => b.id === "ws-archon-live")).toBe(false);
        expect(guestPlan.blocks.some((b) => b.id === "ws-fissure-fis-storm")).toBe(false);
        expect(guestPlan.blocks.some((b) => b.id === "ws-fissure-fis-sp")).toBe(false);
        expect(guestPlan.blocks.some((b) => b.id === `syn-${SY.THE_HOLDFASTS}`)).toBe(false);
        expect(guestPlan.blocks.some((b) => b.id === `syn-${SY.CAVIA}`)).toBe(false);
        expect(guestPlan.blocks.some((b) => b.id === `syn-${SY.THE_HEX}`)).toBe(false);
        expect(guestPlan.blocks.some((b) => b.id === `syn-${SY.FORNAX_ALLIANCE}`)).toBe(false);
        // Non-spoiler Ostron IS allowed
        expect(guestPlan.blocks.some((b) => b.id === `syn-${SY.OSTRON}`)).toBe(true);
    });

    // ── P1.2: World State error, fetchedAt, official fallback, missingCommunityFields ──
    it("enforces worldStateFetchedAt freshness, error degraded status, and missingCommunityFields", () => {
        const ws = makeWorldStateFixture(nowMs);

        // Stale fetchedAt (> 15m old) -> offline
        const staleFetchPlan = buildSessionTimePlan({
            budgetMinutes: 60,
            nowMs,
            masteryRank: 20,
            worldState: ws,
            worldStateFetchedAt: nowMs - 20 * 60_000,
            syndicates: sampleSyndicates,
            activeGoalCount: 0,
            completedPrereqs: fullPrereqs,
            spoilerProtection: true,
            locale: "en-US",
            timeZone: "UTC",
        });
        expect(staleFetchPlan.hasLiveWorldState).toBe(false);
        expect(staleFetchPlan.worldStateFeedStatus).toBe("offline");
        expect(staleFetchPlan.blocks.some((b) => b.sourceKind === "live")).toBe(false);

        // Degraded error status -> "degraded" / "Degraded snapshot"
        const degradedPlan = buildSessionTimePlan({
            budgetMinutes: 60,
            nowMs,
            masteryRank: 20,
            worldState: ws,
            worldStateError: "Temporary WFCD error",
            worldStateFetchedAt: nowMs,
            syndicates: sampleSyndicates,
            activeGoalCount: 0,
            completedPrereqs: fullPrereqs,
            spoilerProtection: true,
            locale: "en-US",
            timeZone: "UTC",
        });
        expect(degradedPlan.worldStateFeedStatus).toBe("degraded");
        expect(degradedPlan.worldStateFeedLabel).toBe("Degraded snapshot");

        // Missing community fields -> alerts & fissures suppressed
        const partialWs = makeWorldStateFixture(nowMs, {
            feed: {
                alertsSource: "community",
                missingCommunityFields: ["alerts", "fissures"],
                recovered: false,
            },
        });
        const partialPlan = buildSessionTimePlan({
            budgetMinutes: 90,
            nowMs,
            masteryRank: 20,
            worldState: partialWs,
            worldStateFetchedAt: nowMs,
            syndicates: sampleSyndicates,
            activeGoalCount: 0,
            completedPrereqs: fullPrereqs,
            spoilerProtection: true,
            locale: "en-US",
            timeZone: "UTC",
        });
        expect(partialPlan.worldStateFeedStatus).toBe("degraded");
        expect(partialPlan.blocks.some((b) => b.id.startsWith("ws-alert-"))).toBe(false);
        expect(partialPlan.blocks.some((b) => b.id.startsWith("ws-fissure-"))).toBe(false);
    });

    it("does not label stale or undated saved World State snapshots as live", () => {
        const staleWs = makeWorldStateFixture(nowMs, {
            apiTimestamp: new Date(nowMs - 2 * 60 * 60_000).toISOString(),
            alertsApiTimestamp: new Date(nowMs - 2 * 60 * 60_000).toISOString(),
        });
        const stalePlan = buildSessionTimePlan({
            budgetMinutes: 60,
            nowMs,
            masteryRank: 20,
            worldState: staleWs,
            syndicates: sampleSyndicates,
            activeGoalCount: 1,
            completedPrereqs: fullPrereqs,
            locale: "en-US",
            timeZone: "UTC",
        });

        expect(stalePlan.hasLiveWorldState).toBe(false);
        expect(stalePlan.blocks.some((b) => b.sourceKind === "live")).toBe(false);
        const fallbackBlock = stalePlan.blocks.find((b) => b.id === "ws-offline-reset");
        expect(fallbackBlock?.sourceKind).toBe("prediction");
        expect(fallbackBlock?.sourceLabel).toBe("Scheduled reset");
    });

    it("during official fallback emits live only for fresh official sections and reports DE official fallback", () => {
        const iso = (offsetMinutes: number) => new Date(nowMs + offsetMinutes * 60_000).toISOString();
        const fallbackWs = makeWorldStateFixture(nowMs, {
            apiTimestamp: new Date(nowMs - 3 * 60 * 60_000).toISOString(),
            alertsApiTimestamp: new Date(nowMs - 2 * 60_000).toISOString(),
            officialFallback: {
                timestamp: new Date(nowMs - 2 * 60_000).toISOString(),
                hasAlerts: true,
                hasFissures: true,
                hasVoidStorms: false,
                primaryError: "WFCD 503",
            },
            fissures: [
                {
                    id: "fis-storm",
                    node: "Sover Strait (Earth Proxima)",
                    nodeKey: "Sover Strait (Earth Proxima)",
                    missionType: "Skirmish",
                    missionTypeKey: "Skirmish",
                    enemyKey: "Grineer",
                    tier: "Lith",
                    tierNum: 1,
                    activation: iso(-10),
                    expiry: iso(15),
                    eta: "15m",
                    isStorm: true,
                    isHard: false,
                    enemy: "Grineer",
                    expired: false,
                },
                {
                    id: "fis-normal",
                    node: "Hepit (Void)",
                    nodeKey: "Hepit (Void)",
                    missionType: "Capture",
                    missionTypeKey: "Capture",
                    enemyKey: "Orokin",
                    tier: "Lith",
                    tierNum: 1,
                    activation: iso(-10),
                    expiry: iso(30),
                    eta: "30m",
                    isStorm: false,
                    isHard: false,
                    enemy: "Orokin",
                    expired: false,
                },
            ],
        });

        const plan = buildSessionTimePlan({
            budgetMinutes: 90,
            nowMs,
            masteryRank: 30,
            worldState: fallbackWs,
            worldStateFetchedAt: nowMs,
            syndicates: sampleSyndicates,
            activeGoalCount: 2,
            completedPrereqs: fullPrereqs,
            locale: "en-US",
            timeZone: "UTC",
        });

        expect(plan.hasLiveWorldState).toBe(true);
        expect(plan.worldStateFeedStatus).toBe("official-fallback");
        expect(plan.worldStateFeedLabel).toBe("DE official fallback");
        expect(plan.blocks.find((b) => b.id === "ws-alert-alert-1")?.sourceKind).toBe("live");
        expect(plan.blocks.find((b) => b.id === "ws-fissure-fis-normal")?.sourceKind).toBe("live");
        expect(plan.blocks.some((b) => b.id === "ws-fissure-fis-storm")).toBe(false);
        expect(plan.blocks.some((b) => b.id === "ws-sortie-live")).toBe(false);
        expect(plan.blocks.some((b) => b.id === "ws-archon-live")).toBe(false);
        expect(plan.blocks.some((b) => b.id === "ws-baro-live")).toBe(false);
    });

    it("never emits live blocks for status-only Baro or World State rows missing a valid future expiry", () => {
        const noExpiryWs = makeWorldStateFixture(nowMs, {
            alerts: [
                {
                    id: "alert-undated",
                    description: "Undated alert",
                    activation: "",
                    expiry: "",
                    node: "Earth",
                    missionType: "Exterminate",
                    faction: "Grineer",
                    reward: "Credits",
                    credits: 1000,
                    items: [],
                },
            ],
            voidTrader: {
                active: true,
                character: "Baro Ki'Teer",
                location: "Larunda Relay",
                inventory: [],
                activation: "",
                expiry: "",
                completed: false,
                schedule: [],
            },
            voidTraders: [
                {
                    active: true,
                    character: "Baro Ki'Teer",
                    location: "Larunda Relay",
                    inventory: [],
                    activation: "",
                    expiry: "",
                    completed: false,
                    schedule: [],
                },
            ],
            sortie: {
                boss: "Vay Hek",
                faction: "Grineer",
                factionKey: "Grineer",
                rewardPool: "Sortie",
                variants: [],
                activation: "",
                expiry: "",
                expired: false,
            },
            archonHunt: {
                boss: "Archon Amar",
                faction: "Narmer",
                missions: [],
                expiry: "",
                active: true,
            },
            fissures: [
                {
                    id: "fis-undated",
                    node: "Hepit (Void)",
                    nodeKey: "Hepit (Void)",
                    missionType: "Capture",
                    missionTypeKey: "Capture",
                    enemyKey: "Orokin",
                    tier: "Lith",
                    tierNum: 1,
                    activation: "",
                    expiry: "",
                    eta: "",
                    isStorm: false,
                    isHard: false,
                    enemy: "Orokin",
                    expired: false,
                },
            ],
        });

        const plan = buildSessionTimePlan({
            budgetMinutes: 90,
            nowMs,
            masteryRank: 30,
            worldState: noExpiryWs,
            worldStateFetchedAt: nowMs,
            syndicates: sampleSyndicates,
            activeGoalCount: 1,
            completedPrereqs: fullPrereqs,
            locale: "en-US",
            timeZone: "UTC",
        });

        expect(plan.blocks.some((b) => b.sourceKind === "live")).toBe(false);
    });

    // ── P1.3: Unsupported standing entitlements, dailyAllowances, Relay pledge ──
    it("excludes Tau/unknown syndicates from MR dailyStandingCap entitlements and treats Rank 5 Tau as maxed", () => {
        expect(hasUnverifiedRankGate(SY.FORNAX_ALLIANCE)).toBe(true);
        expect(hasUnverifiedRankGate(SY.CLEAVING_GLAIVE)).toBe(true);
        expect(hasUnverifiedRankGate("syndicate_future_unverified_vendor")).toBe(true);
        expect(hasUnverifiedRankGate(SY.STEEL_MERIDIAN)).toBe(false);

        const tauSyndicates: SyndicateState[] = [
            { id: SY.FORNAX_ALLIANCE, name: "Fornax Alliance", rank: 5 }, // maxed rank 5 -> excluded
            { id: SY.CLEAVING_GLAIVE, name: "Cleaving Glaive", rank: 3 }, // visible & <5 -> unverified vendor gate, NO MR +31,000 claim
        ];

        const plan = buildSessionTimePlan({
            budgetMinutes: 60,
            nowMs,
            masteryRank: 30,
            worldState: null,
            syndicates: tauSyndicates,
            activeGoalCount: 0,
            completedPrereqs: fullPrereqs,
            spoilerProtection: true,
            locale: "en-US",
            timeZone: "UTC",
        });

        expect(plan.blocks.some((b) => b.id === `syn-${SY.FORNAX_ALLIANCE}`)).toBe(false);

        const glaiveBlock = plan.blocks.find((b) => b.id === `syn-${SY.CLEAVING_GLAIVE}`);
        expect(glaiveBlock).toBeDefined();
        expect(glaiveBlock?.unverifiedRankGate).toBe(true);
        expect(glaiveBlock?.rankGateNote).toBe(UNVERIFIED_RANK_GATE_LABEL);
        expect(glaiveBlock?.standingAllocation).toBeUndefined();
        expect(glaiveBlock?.title).not.toContain("31,000");
    });

    it("respects fresh imported dailyAllowances and requires pledged === true before naming a Relay faction", () => {
        const observations: AccountObservations = {
            source: "warframe-profile",
            importedAt: new Date(nowMs - 10 * 60_000).toISOString(),
            dailyAllowances: {
                DailyAffiliation: 12_500,
                DailyAffiliationCetus: 0, // capped out today -> must be skipped
                DailyAffiliationZariman: 8_000,
            },
        };

        const unpledgedSyndicates: SyndicateState[] = [
            { id: SY.STEEL_MERIDIAN, name: "Steel Meridian", rank: 2, pledged: false },
            { id: SY.OSTRON, name: "Ostron", rank: 2 },
            { id: SY.THE_HOLDFASTS, name: "The Holdfasts", rank: 2, standing: 30_000, standingCap: 44_000, standingKnown: true },
        ];

        const plan = buildSessionTimePlan({
            budgetMinutes: 90,
            nowMs,
            masteryRank: 30,
            worldState: null,
            syndicates: unpledgedSyndicates,
            activeGoalCount: 0,
            completedPrereqs: fullPrereqs,
            spoilerProtection: true,
            accountObservations: observations,
            locale: "en-US",
            timeZone: "UTC",
        });

        // Must NOT name Steel Meridian since pledged !== true; instead show generic pledge prompt capped at 12,500
        expect(plan.blocks.some((b) => b.id === `syn-${SY.STEEL_MERIDIAN}`)).toBe(false);
        const pledgeBlock = plan.blocks.find((b) => b.id === "syn-relay-pledge");
        expect(pledgeBlock).toBeDefined();
        expect(pledgeBlock?.title).toContain("Pledge a Relay Syndicate");
        expect(pledgeBlock?.standingAllocation).toBe(12_500);

        // Ostron has 0 remaining daily allowance -> skipped
        expect(plan.blocks.some((b) => b.id === `syn-${SY.OSTRON}`)).toBe(false);

        // Holdfasts capped to 8,000 remaining allowance & notes 14,000 to rank cap
        const holdfastsBlock = plan.blocks.find((b) => b.id === `syn-${SY.THE_HOLDFASTS}`);
        expect(holdfastsBlock?.standingAllocation).toBe(8_000);
        expect(holdfastsBlock?.detail).toContain("14,000 to rank cap");
    });

    // ── P1.4: Expiry-bounded and UTC daily-reset-bounded scheduling ──────────
    it("sorts live World State windows by earliest expiry and never schedules blocks past their hard expiry", () => {
        const iso = (offsetMinutes: number) => new Date(nowMs + offsetMinutes * 60_000).toISOString();
        const tightWs = makeWorldStateFixture(nowMs, {
            alerts: [
                {
                    id: "alert-short",
                    description: "Expiring alert",
                    activation: iso(-20),
                    expiry: iso(7), // expires in 7m -> flexible 10m clamped to 7m
                    node: "Earth",
                    missionType: "Capture",
                    faction: "Grineer",
                    reward: "Nitain",
                    credits: 5000,
                    items: [],
                },
            ],
            fissures: [
                {
                    id: "fis-too-late",
                    node: "Hepit (Void)",
                    nodeKey: "Hepit (Void)",
                    missionType: "Capture",
                    missionTypeKey: "Capture",
                    enemyKey: "Orokin",
                    tier: "Lith",
                    tierNum: 1,
                    activation: iso(-10),
                    expiry: iso(10), // after 7m alert, only 3m left (< 5m min) -> must be skipped!
                    eta: "10m",
                    isStorm: false,
                    isHard: false,
                    enemy: "Orokin",
                    expired: false,
                },
            ],
            sortie: {
                boss: "Vay Hek",
                faction: "Grineer",
                factionKey: "Grineer",
                rewardPool: "Sortie",
                variants: [],
                activation: iso(-120),
                expiry: iso(12), // 15m fixed sortie cannot fit in 12m window -> must be skipped!
                expired: false,
            },
            archonHunt: null,
            voidTrader: null,
            voidTraders: [],
        });

        const plan = buildSessionTimePlan({
            budgetMinutes: 60,
            nowMs,
            masteryRank: 20,
            worldState: tightWs,
            worldStateFetchedAt: nowMs,
            syndicates: [],
            activeGoalCount: 0,
            completedPrereqs: fullPrereqs,
            includeSyndicates: false,
            includeFarming: false,
            locale: "en-US",
            timeZone: "UTC",
        });

        const alertBlock = plan.blocks.find((b) => b.id === "ws-alert-alert-short");
        expect(alertBlock?.minutes).toBe(7);
        expect(plan.blocks.some((b) => b.id === "ws-fissure-fis-too-late")).toBe(false);
        expect(plan.blocks.some((b) => b.id === "ws-sortie-live")).toBe(false);
    });

    it("bounds pre-reset daily standing blocks by remaining minutes before 00:00 UTC", () => {
        // 23:56:00 UTC -> only 4 minutes until daily reset
        const nearResetMs = Date.UTC(2026, 5, 10, 23, 56, 0);
        const nearResetPlan = buildSessionTimePlan({
            budgetMinutes: 60,
            nowMs: nearResetMs,
            masteryRank: 20,
            worldState: null,
            syndicates: sampleSyndicates,
            activeGoalCount: 0,
            completedPrereqs: fullPrereqs,
            includeWorldState: false,
            includeFarming: false,
            locale: "en-US",
            timeZone: "UTC",
        });
        expect(nearResetPlan.blocks.filter((b) => b.category === "syndicates")).toHaveLength(0);

        // 23:48:00 UTC -> 12 minutes until daily reset; standing blocks must sum to <= 12m
        const twelveMinLeftMs = Date.UTC(2026, 5, 10, 23, 48, 0);
        const twelveMinPlan = buildSessionTimePlan({
            budgetMinutes: 90,
            nowMs: twelveMinLeftMs,
            masteryRank: 20,
            worldState: null,
            syndicates: sampleSyndicates,
            activeGoalCount: 0,
            completedPrereqs: fullPrereqs,
            includeWorldState: false,
            includeFarming: false,
            locale: "en-US",
            timeZone: "UTC",
        });
        const standingMinutes = twelveMinPlan.blocks
            .filter((b) => b.category === "syndicates")
            .reduce((sum, b) => sum + b.minutes, 0);
        expect(standingMinutes).toBeGreaterThan(0);
        expect(standingMinutes).toBeLessThanOrEqual(12);
    });
});

describe("session planner preference persistence", () => {
    let store: Map<string, string>;

    beforeEach(() => {
        store = new Map<string, string>();
        vi.stubGlobal("window", {
            localStorage: {
                getItem: (key: string) => store.get(key) ?? null,
                setItem: (key: string, value: string) => {
                    store.set(key, value);
                },
                removeItem: (key: string) => {
                    store.delete(key);
                },
            },
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("persists, reloads, and resets preferences cleanly", () => {
        const custom = {
            budgetMinutes: 90 as const,
            includeWorldState: true,
            includeSyndicates: false,
            includeFarming: true,
        };
        saveSessionPlannerPrefs(custom);
        expect(store.has(SESSION_PLANNER_STORAGE_KEY)).toBe(true);
        expect(loadSessionPlannerPrefs()).toEqual(custom);

        const reset = resetSessionPlannerPrefs();
        expect(reset).toEqual(DEFAULT_SESSION_PLANNER_PREFS);
        expect(store.has(SESSION_PLANNER_STORAGE_KEY)).toBe(false);
        expect(loadSessionPlannerPrefs()).toEqual(DEFAULT_SESSION_PLANNER_PREFS);
    });

    it("falls back to defaults on corrupt stored JSON", () => {
        store.set(SESSION_PLANNER_STORAGE_KEY, "{not valid json");
        expect(loadSessionPlannerPrefs()).toEqual(DEFAULT_SESSION_PLANNER_PREFS);
    });
});
