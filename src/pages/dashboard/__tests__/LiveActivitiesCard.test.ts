import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { summarizeVisibleWorldActivities } from "../../../lib/useVisibleWorldActivitySummary";
import { alertCompletionKey, eventCompletionKey } from "../../../lib/worldStateCache";
import LiveActivitiesCard from "../LiveActivitiesCard";
import LiveOriginStrip from "../LiveOriginStrip";
import MissionFocus from "../MissionFocus";
import type { DashboardData } from "../useDashboardData";

describe("LiveActivitiesCard", () => {
    it("renders active Deep (CT_LAB) and Temporal (CT_HEX) Archimedea rows with quick-complete toggles", () => {
        const now = Date.parse("2026-12-19T12:00:00.000Z");
        const data = {
            now,
            doneWorldStateActivityInstances: [],
            opportunities: [],
            circuit: { normalChoices: [], hardChoices: [] },
            worldData: {
                sortie: null,
                archonHunt: null,
                arbitration: null,
                steelPath: null,
                archimedeas: [
                    {
                        tag: "CT_LAB",
                        endDate: "2026-12-21T12:00:00.000Z",
                        expired: false,
                        variants: [
                            { type: "Alchemy", node: "Cambire", modifier: "", modifierDescription: "", risks: [] },
                        ],
                    },
                    {
                        tag: "CT_HEX",
                        endDate: "2026-12-21T12:00:00.000Z",
                        expired: false,
                        variants: [
                            { type: "Legacyte Harvest", node: "Höllvania", modifier: "", modifierDescription: "", risks: [] },
                        ],
                    },
                    {
                        tag: "CT_LAB",
                        endDate: "2026-12-18T12:00:00.000Z",
                        expired: false,
                        variants: [],
                    },
                ],
            },
        } as unknown as DashboardData;

        const html = renderToStaticMarkup(createElement(LiveActivitiesCard, { data }));
        expect(html).toContain("Deep Archimedea");
        expect(html).toContain("Temporal Archimedea");
        expect(html).toContain("Mark Deep Archimedea completed");
        expect(html).toContain("Mark Temporal Archimedea completed");
        expect(html).toContain("2d 0h");
    });

    it("counts only remaining incomplete items in tab badges, collapses completed entries, and hides completed opportunities", () => {
        const now = Date.parse("2026-12-25T16:00:00.000Z");
        const alertDone = {
            id: "alert-1",
            description: "Gift of the Lotus",
            activation: "2026-12-25T15:00:00.000Z",
            expiry: "2026-12-26T16:00:00.000Z",
            node: "E Prime (Earth)",
            missionType: "Exterminate",
            faction: "Grineer",
            reward: "Orokin Reactor Blueprint",
            credits: 0,
            items: ["Orokin Reactor Blueprint"],
        };
        const eventDone = {
            id: "event-1",
            description: "Thermia Fractures",
            tooltip: "Seal fractures",
            active: true,
            activation: "2026-12-25T12:00:00.000Z",
            expiry: "2026-12-27T12:00:00.000Z",
            node: "Orb Vallis (Venus)",
            rewards: [],
            interimSteps: [],
        };
        const invPending = {
            id: "inv-pending",
            node: "Seimeni (Ceres)",
            nodeName: "Seimeni",
            planet: "Ceres",
            displayLabel: "Ceres (Seimeni)",
            desc: "Grineer Offensive",
            attackingFaction: "Grineer",
            defendingFaction: "Corpus",
            attackerReward: { asString: "Orokin Catalyst Blueprint", items: ["Orokin Catalyst Blueprint"], countedItems: [], credits: 0 },
            defenderReward: { asString: "Forma Blueprint", items: ["Forma Blueprint"], countedItems: [], credits: 0 },
            completion: 62,
            count: 62,
            requiredRuns: 100,
            completed: false,
            eta: "4h",
            vsInfestation: false,
            isAttackerWinning: true,
            rewardTypes: ["catalyst", "forma"],
        };
        const invDone = {
            ...invPending,
            id: "inv-done",
            node: "Terminus (Mercury)",
            nodeName: "Terminus",
            planet: "Mercury",
            displayLabel: "Mercury (Terminus)",
            attackerReward: { asString: "3x Fieldron", items: ["3x Fieldron"], countedItems: [], credits: 0 },
            defenderReward: { asString: "3x Detonite Injector", items: ["3x Detonite Injector"], countedItems: [], credits: 0 },
            rewardTypes: ["fieldron", "detonite"],
        };
        const nwDone = {
            id: "nw-1",
            title: "Completed Act",
            desc: "Already finished",
            reputation: 4500,
            isDaily: false,
            isElite: false,
            isPermanent: false,
            activation: "2026-12-25T00:00:00.000Z",
            expiry: "2026-12-28T00:00:00.000Z",
        };
        const alertKey = alertCompletionKey(alertDone)!;
        const eventKey = eventCompletionKey(eventDone)!;

        const baseData = {
            now,
            worldData: {
                apiTimestamp: "2026-12-25T15:59:00.000Z",
                sortie: null,
                archonHunt: null,
                arbitration: null,
                steelPath: null,
                archimedeas: [],
            },
            worldError: null,
            visibleAlerts: [alertDone],
            visibleEvents: [eventDone],
            visibleInvasions: [invPending, invDone],
            visibleNightwave: [nwDone],
            doneWorldStateActivityInstances: [alertKey],
            doneEventInstances: [eventKey],
            doneInvasions: ["inv-done"],
            doneNightwaveChallenges: ["nw-1"],
            opportunities: [
                {
                    id: "invasion:inv-done",
                    category: "invasion",
                    title: "Done Invasion Opp",
                    subtitle: "Mercury",
                    matchReasons: ["Goal match · Fieldron"],
                    accessState: "ready",
                    score: 70,
                    targetPage: "world_state",
                },
                {
                    id: "invasion:inv-pending",
                    category: "invasion",
                    title: "Pending Invasion Opp",
                    subtitle: "Ceres",
                    matchReasons: ["Unowned · Orokin Catalyst Blueprint"],
                    accessState: "ready",
                    score: 64,
                    targetPage: "world_state",
                },
            ],
            circuit: { normalChoices: [], hardChoices: [] },
            navigateTo: () => {},
            refreshWorldState: () => {},
        } as unknown as DashboardData;

        // Alerts tab: 0 remaining, Completed (2) collapsed drawer, completed opportunity filtered out
        const alertsHtml = renderToStaticMarkup(createElement(LiveActivitiesCard, { data: baseData, initialTab: "alerts" }));
        expect(alertsHtml).toContain("Alerts &amp; Events</span><span class=\"shrink-0 rounded-full bg-[color:var(--wf-surface-1)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[color:var(--wf-text-dim)]\">0</span>");
        expect(alertsHtml).toContain("Invasions</span><span class=\"shrink-0 rounded-full bg-[color:var(--wf-surface-1)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[color:var(--wf-text-dim)]\">1</span>");
        expect(alertsHtml).toContain("Nightwave</span><span class=\"shrink-0 rounded-full bg-[color:var(--wf-surface-1)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[color:var(--wf-text-dim)]\">0</span>");
        expect(alertsHtml).toContain("All active Alerts and Events completed.");
        expect(alertsHtml).toContain("Completed (2)");
        expect(alertsHtml).not.toContain("Done Invasion Opp");
        expect(alertsHtml).toContain("Pending Invasion Opp");

        // Invasions tab: shows highlight badge on pending invasion, collapses completed invasion into Completed (1)
        const invHtml = renderToStaticMarkup(createElement(LiveActivitiesCard, { data: baseData, initialTab: "invasions" }));
        expect(invHtml).toContain("Catalyst");
        expect(invHtml).toContain("Ceres (Seimeni)");
        expect(invHtml).not.toContain("Mercury (Terminus)");
        expect(invHtml).toContain("Completed (1)");

        // Nightwave tab: shows completed summary and Completed (1) drawer
        const nwHtml = renderToStaticMarkup(createElement(LiveActivitiesCard, { data: baseData, initialTab: "nightwave" }));
        expect(nwHtml).toContain("All active Nightwave acts completed.");
        expect(nwHtml).toContain("Completed (1)");
        expect(nwHtml).not.toContain("Already finished");
    });

    it("surfaces DE official fallback status in LiveOriginStrip and LiveActivitiesCard", () => {
        const now = Date.parse("2026-12-25T16:30:00.000Z");
        const fallbackWarning = "Community feed unavailable (World state API returned 404). Showing live official alerts and fissures; invasions, cycles, traders, and Nightwave are unavailable until the community feed recovers.";
        const data = {
            now,
            worldData: {
                apiTimestamp: "",
                officialFallback: {
                    timestamp: "2026-12-25T16:29:40.000Z",
                    hasAlerts: true,
                    hasFissures: true,
                    hasVoidStorms: true,
                    primaryError: "World state API returned 404",
                },
                sortie: null,
                archonHunt: null,
                arbitration: null,
                steelPath: null,
                archimedeas: [],
                globalUpgrades: [],
            },
            worldError: fallbackWarning,
            worldLoading: false,
            worldRefreshing: false,
            visibleAlerts: [],
            visibleEvents: [],
            visibleInvasions: [],
            visibleNightwave: [],
            doneWorldStateActivityInstances: [],
            doneEventInstances: [],
            doneInvasions: [],
            doneNightwaveChallenges: [],
            opportunities: [],
            circuit: { normalChoices: [], hardChoices: [] },
            baroStatus: { present: false, label: "Baro", detail: "Scheduled", timeLeftMs: null, timeUntilMs: 86_400_000, location: "", source: "prediction" },
            resets: { dailyCountdown: "7h", weeklyCountdown: "3d" },
            navigateTo: () => {},
            refreshWorldState: () => {},
        } as unknown as DashboardData;

        const cardHtml = renderToStaticMarkup(createElement(LiveActivitiesCard, { data, initialTab: "invasions" }));
        expect(cardHtml).toContain("DE official fallback");
        expect(cardHtml).toContain("Official alerts and fissures &amp; Void Storms are current.");
        expect(cardHtml).toContain("Invasions are unavailable while the community feed is down.");

        const stripHtml = renderToStaticMarkup(createElement(LiveOriginStrip, { data }));
        expect(stripHtml).toContain("DE official fallback");
    });

    it("excludes a single pending alert from Dashboard counts and rows when Alert missions is hidden", () => {
        const now = Date.parse("2026-12-26T00:00:00.000Z");
        const pendingAlert = {
            id: "alert-only",
            description: "Gift of the Lotus",
            activation: "2026-12-25T20:00:00.000Z",
            expiry: "2026-12-27T20:00:00.000Z",
            node: "SolNode30",
            missionType: "Disruption",
            faction: "Grineer",
            reward: "Forma Umbra",
            credits: 10000,
            items: ["Forma Umbra"],
        };
        const summary = summarizeVisibleWorldActivities(
            { alerts: [pendingAlert], events: [], invasions: [], nightwave: [], total: 1 },
            { doneActivityInstances: [], doneEventInstances: [], doneInvasions: [], doneNightwaveChallenges: [] },
            ["alerts"],
        );

        const data = {
            now,
            isNewPlayer: false,
            hasImportedProfile: true,
            masteryRankLabel: "MR 25",
            effectiveMr: 25,
            progressPercent: 50,
            xpRemainingToNextRank: 50_000,
            isMaxRank: false,
            totalXp: 1_500_000,
            masterySummary: { ownedUnmasteredCount: 0, craftRightNowCount: 0 },
            progressionSteps: [],
            actionableSteps: [],
            activeGoalCount: 0,
            activeGoals: [],
            worldActivityCount: summary.remainingTotal,
            worldData: {
                apiTimestamp: "2026-12-25T23:59:00.000Z",
                sortie: null,
                archonHunt: null,
                arbitration: null,
                steelPath: null,
                archimedeas: [],
            },
            worldError: null,
            visibleAlerts: summary.alerts,
            visibleEvents: summary.events,
            visibleInvasions: summary.invasions,
            visibleNightwave: summary.nightwave,
            doneWorldStateActivityInstances: [],
            doneEventInstances: [],
            doneInvasions: [],
            doneNightwaveChallenges: [],
            opportunities: [],
            circuit: { normalChoices: [], hardChoices: [] },
            navigateTo: () => {},
            refreshWorldState: () => {},
        } as unknown as DashboardData;

        const cardHtml = renderToStaticMarkup(createElement(LiveActivitiesCard, { data, initialTab: "alerts" }));
        expect(cardHtml).toContain("No active Alerts or World Events in this snapshot.");
        expect(cardHtml).not.toContain("Gift of the Lotus");
        expect(cardHtml).not.toContain("Forma Umbra");

        const focusHtml = renderToStaticMarkup(createElement(MissionFocus, { data }));
        expect(focusHtml).toContain("0 live activities in range");
    });
});
