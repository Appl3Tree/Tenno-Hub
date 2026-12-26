import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLiveOpportunities } from "../../domain/logic/liveOpportunities";
import { summarizeVisibleWorldActivities, useVisibleWorldActivitySummary } from "../useVisibleWorldActivitySummary";
import { alertCompletionKey, eventCompletionKey, fetchWorldState, type CurrentWorldActivitySummary, type WorldStateData } from "../worldStateCache";
import worldStateFixture from "./fixtures/world-state-2026-11-11.json";

const NOW = Date.parse(worldStateFixture.timestamp);

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it("keeps saved community rows out of pending counts and opportunities until the feed recovers", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const officialAlert = {
        _id: { $oid: "official-alert" },
        Activation: { $date: { $numberLong: String(NOW - 60_000) } },
        Expiry: { $date: { $numberLong: String(NOW + 60_000) } },
        MissionInfo: { location: "SolNode1", missionType: "MT_SURVIVAL", missionReward: { items: ["Forma"] } },
    };
    const communityFeed = {
        ...worldStateFixture,
        invasions: [{
            id: "inv-community",
            node: "Terminus (Mercury)",
            attackerReward: { asString: "Dera Vandal Barrel", items: ["Dera Vandal Barrel"] },
            count: 5,
            requiredRuns: 10,
        }],
    };
    vi.stubGlobal("fetch", vi.fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json(communityFeed))
        .mockResolvedValueOnce(new Response("Outage", { status: 503 }))
        .mockResolvedValueOnce(Response.json({ Time: NOW / 1000, Alerts: [officialAlert] }))
        .mockResolvedValueOnce(new Response("Outage", { status: 503 }))
        .mockResolvedValueOnce(Response.json({ Time: NOW / 1000, ActiveMissions: [] }))
        .mockResolvedValueOnce(Response.json(communityFeed)));

    function Pending({ data }: { data: WorldStateData }) {
        const summary = useVisibleWorldActivitySummary(data, NOW);
        return createElement("output", null,
            `${summary.remainingTotal} pending: ${summary.alerts.map((alert) => alert.id).join(",")}; `
            + `${summary.remainingEvents} events, ${summary.remainingInvasions} invasions, ${summary.remainingNightwave} Nightwave`,
        );
    }
    const render = (data: WorldStateData) => renderToStaticMarkup(createElement(Pending, { data }));
    const opportunities = (data: WorldStateData) => buildLiveOpportunities({
        snapshot: { data, fetchedAt: NOW, isLoading: false, isRefreshing: false, error: null },
        now: NOW,
        goals: [],
        inventory: { counts: {} },
        completedPrereqs: {},
        starChartCompletedNodes: {},
        spoilerProtectionEnabled: false,
        masteryRank: null,
    });

    const live = await fetchWorldState(true);
    expect(render(live)).toContain("4 pending: alert-current; 1 events, 1 invasions, 1 Nightwave");
    expect(opportunities(live).map(({ category }) => category)).toContain("event");

    const fallback = await fetchWorldState(true);
    expect(render(fallback)).toContain("1 pending: official-alert; 0 events, 0 invasions, 0 Nightwave");
    expect(opportunities(fallback).map(({ category }) => category)).not.toContain("event");
    expect(opportunities(fallback).map(({ category }) => category)).not.toContain("invasion");
    expect(fallback.invasions.map(({ id }) => id)).toEqual(["inv-community"]);

    const fissuresOnly = await fetchWorldState(true);
    expect(render(fissuresOnly)).toContain("0 pending: ; 0 events, 0 invasions, 0 Nightwave");
    expect(render(await fetchWorldState(true))).toContain("4 pending: alert-current; 1 events, 1 invasions, 1 Nightwave");
});

describe("summarizeVisibleWorldActivities", () => {
    it("computes remaining and completed counts across alerts, events, invasions, and nightwave", () => {
        const alertA = {
            id: "a1",
            description: "Alert A",
            activation: "2026-12-25T10:00:00.000Z",
            expiry: "2026-12-26T10:00:00.000Z",
            node: "E Prime (Earth)",
            missionType: "Exterminate",
            faction: "Grineer",
            reward: "Forma",
            credits: 0,
            items: ["Forma"],
        };
        const alertB = { ...alertA, id: "a2", node: "Terminus (Mercury)" };
        const eventA = {
            id: "e1",
            description: "Thermia Fractures",
            tooltip: "",
            active: true,
            activation: "2026-12-25T00:00:00.000Z",
            expiry: "2026-12-27T00:00:00.000Z",
            rewards: [],
            interimSteps: [],
        };
        const summary: CurrentWorldActivitySummary = {
            alerts: [alertA, alertB],
            events: [eventA],
            invasions: [
                { id: "inv-1", node: "Seimeni (Ceres)", nodeName: "Seimeni", planet: "Ceres", displayLabel: "Ceres (Seimeni)" } as CurrentWorldActivitySummary["invasions"][number],
                { id: "inv-2", node: "Gabii (Ceres)", nodeName: "Gabii", planet: "Ceres", displayLabel: "Ceres (Gabii)" } as CurrentWorldActivitySummary["invasions"][number],
            ],
            nightwave: [
                { id: "nw-1", title: "Act 1", desc: "", reputation: 4500, isDaily: false, isElite: false, isPermanent: false, activation: "", expiry: "" },
            ],
            total: 6,
        };

        const result = summarizeVisibleWorldActivities(summary, {
            doneActivityInstances: [alertCompletionKey(alertA)!],
            doneEventInstances: [eventCompletionKey(eventA)!],
            doneInvasions: ["inv-1"],
            doneNightwaveChallenges: ["nw-1"],
        });

        expect(result.total).toBe(6);
        expect(result.doneTotal).toBe(4);
        expect(result.remainingTotal).toBe(2);
        expect(result.remainingAlerts).toBe(1);
        expect(result.doneAlertsCount).toBe(1);
        expect(result.remainingEvents).toBe(0);
        expect(result.doneEventsCount).toBe(1);
        expect(result.remainingInvasions).toBe(1);
        expect(result.doneInvasionsCount).toBe(1);
        expect(result.remainingNightwave).toBe(0);
        expect(result.doneNightwaveCount).toBe(1);
    });

    it("removes hidden categories from both rows and counts before summarizing", () => {
        const pendingAlert = {
            id: "a-pending",
            description: "Gift of the Lotus",
            activation: "2026-12-25T10:00:00.000Z",
            expiry: "2026-12-26T10:00:00.000Z",
            node: "E Prime (Earth)",
            missionType: "Exterminate",
            faction: "Grineer",
            reward: "Orokin Reactor Blueprint",
            credits: 0,
            items: ["Orokin Reactor Blueprint"],
        };
        const summary: CurrentWorldActivitySummary = {
            alerts: [pendingAlert],
            events: [],
            invasions: [],
            nightwave: [],
            total: 1,
        };
        const emptyDone = {
            doneActivityInstances: [],
            doneEventInstances: [],
            doneInvasions: [],
            doneNightwaveChallenges: [],
        };

        const visible = summarizeVisibleWorldActivities(summary, emptyDone, []);
        expect(visible.alerts).toHaveLength(1);
        expect(visible.total).toBe(1);
        expect(visible.remainingAlerts).toBe(1);
        expect(visible.remainingTotal).toBe(1);

        const hiddenAlerts = summarizeVisibleWorldActivities(summary, emptyDone, ["alerts"]);
        expect(hiddenAlerts.alerts).toEqual([]);
        expect(hiddenAlerts.total).toBe(0);
        expect(hiddenAlerts.remainingAlerts).toBe(0);
        expect(hiddenAlerts.doneAlertsCount).toBe(0);
        expect(hiddenAlerts.remainingTotal).toBe(0);
        expect(hiddenAlerts.doneTotal).toBe(0);
    });
});
