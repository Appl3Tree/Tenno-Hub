import { describe, expect, it } from "vitest";
import { summarizeVisibleWorldActivities } from "../useVisibleWorldActivitySummary";
import { alertCompletionKey, eventCompletionKey, type CurrentWorldActivitySummary } from "../worldStateCache";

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
