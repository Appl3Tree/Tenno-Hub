import { describe, expect, it } from "vitest";
import type { LiveOpportunity } from "../../../domain/logic/liveOpportunities";
import {
    alertCompletionKey,
    eventCompletionKey,
    type Invasion,
    type NightwaveAct,
    type WorldStateAlert,
    type WsEvent,
} from "../../../lib/worldStateCache";
import { buildLiveBellSummary, formatBellExpiry, getBellBadgeCount } from "../liveBellSummary";

function makeInvasion(overrides: Partial<Invasion> = {}): Invasion {
    return {
        id: "inv-1",
        node: "Hydron (Sedna)",
        nodeKey: "SolNode195",
        desc: "Grineer Offensive",
        attackingFaction: "Grineer",
        defendingFaction: "Corpus",
        completion: 42.5,
        count: 4250,
        requiredRuns: 10000,
        completed: false,
        eta: "1h",
        vsInfestation: false,
        isAttackerWinning: false,
        rewardTypes: [],
        attackerReward: { asString: "Orokin Catalyst Blueprint" },
        defenderReward: { asString: "Orokin Reactor Blueprint" },
        ...overrides,
    };
}

function makeAlert(overrides: Partial<WorldStateAlert> = {}): WorldStateAlert {
    return {
        id: "alert-1",
        description: "Gift From The Lotus",
        activation: "2026-12-19T10:00:00.000Z",
        expiry: "2026-12-19T14:00:00.000Z",
        node: "Cassini (Saturn)",
        missionType: "Survival",
        faction: "Grineer",
        reward: "Forma Blueprint",
        credits: 10000,
        items: ["Forma Blueprint"],
        ...overrides,
    };
}

function makeEvent(overrides: Partial<WsEvent> = {}): WsEvent {
    return {
        id: "event-1",
        description: "Thermia Fractures",
        tooltip: "Seal fractures in Orb Vallis",
        expiry: "2026-12-20T12:00:00.000Z",
        active: true,
        node: "Orb Vallis",
        rewards: [{ asString: "Opticor Vandal", items: ["Opticor Vandal"], countedItems: [], credits: 0 }],
        interimSteps: [],
        ...overrides,
    };
}

function makeNightwave(overrides: Partial<NightwaveAct> = {}): NightwaveAct {
    return {
        id: "nw-1",
        isDaily: false,
        isElite: true,
        isPermanent: false,
        desc: "Complete 3 Sorties",
        title: "Sortie Specialist",
        reputation: 7000,
        expiry: "2026-12-21T00:00:00.000Z",
        ...overrides,
    };
}

function makeOpportunity(overrides: Partial<LiveOpportunity> = {}): LiveOpportunity {
    return {
        id: "fissure:f1",
        category: "fissure",
        title: "Axi Fissure · Disruption",
        subtitle: "Apollo (Lua)",
        matchReasons: ["Goal match · Mesa Prime Systems"],
        accessState: "ready",
        score: 90,
        targetPage: "relic_planner",
        ...overrides,
    };
}

describe("liveBellSummary", () => {
    const now = new Date("2026-12-19T12:00:00.000Z").getTime();

    it("highlights urgent invasion rewards and sorts pending items ahead of completed ones", () => {
        const doneReactor = makeInvasion({
            id: "inv-done",
            node: "Ceres",
            completion: 85,
            attackerReward: { asString: "Orokin Reactor Blueprint" },
            defenderReward: null,
        });
        const pendingCatalyst = makeInvasion({
            id: "inv-cat",
            node: "Sedna",
            completion: 60,
            attackerReward: { asString: "Orokin Catalyst Blueprint" },
            defenderReward: { asString: "3x Fieldron" },
        });
        const nonUrgent = makeInvasion({
            id: "inv-skip",
            node: "Mars",
            attackerReward: { asString: "10,000 Credits" },
            defenderReward: null,
        });

        const summary = buildLiveBellSummary({
            invasions: [doneReactor, nonUrgent, pendingCatalyst],
            alerts: [],
            events: [],
            nightwave: [],
            now,
            doneInvasions: new Set(["inv-done"]),
        });

        expect(summary.urgentRewards.map((item) => item.invasionId)).toEqual(["inv-cat", "inv-done"]);
        expect(summary.urgentRewards[0].highlightTag).toBe("Catalyst");
        expect(summary.urgentRewards[0].isDone).toBe(false);
        expect(summary.urgentRewards[1].isDone).toBe(true);
    });

    it("tracks completion keys for alerts, events, and nightwave while filtering expired entries", () => {
        const activeAlert = makeAlert();
        const expiredAlert = makeAlert({
            id: "alert-expired",
            expiry: "2026-12-19T11:59:00.000Z",
        });
        const activeEvent = makeEvent();
        const activeNw = makeNightwave();

        const alertKey = alertCompletionKey(activeAlert)!;
        const eventKey = eventCompletionKey(activeEvent)!;

        const summary = buildLiveBellSummary({
            invasions: [],
            alerts: [activeAlert, expiredAlert],
            events: [activeEvent],
            nightwave: [activeNw],
            now,
            doneAlerts: new Set([alertKey]),
            doneEvents: new Set(),
            doneNightwave: new Set(),
        });

        expect(summary.activeItems).toHaveLength(3);
        expect(summary.activeItems.map((item) => item.id)).toEqual(["event-1", "nw-1", "alert-1"]);
        expect(summary.activeItems[2].isDone).toBe(true);
        expect(summary.activeItems[2].completionKey).toBe(alertKey);
        expect(summary.activeItems[0].completionKey).toBe(eventKey);
    });

    it("filters goal-matched live signals to ready goal opportunities and computes smart badge count", () => {
        const goalFissure = makeOpportunity();
        const lockedGoal = makeOpportunity({
            id: "fissure:locked",
            accessState: "locked",
            matchReasons: ["Goal match · Requiem"],
        });
        const genericFissure = makeOpportunity({
            id: "fissure:generic",
            matchReasons: ["Active fissure"],
        });

        const summary = buildLiveBellSummary({
            invasions: [makeInvasion({ id: "inv-forma", attackerReward: { asString: "Forma Blueprint" }, defenderReward: null })],
            alerts: [makeAlert()],
            events: [],
            nightwave: [makeNightwave()],
            opportunities: [goalFissure, lockedGoal, genericFissure],
            now,
        });

        expect(summary.goalSignals).toHaveLength(1);
        expect(summary.goalSignals[0].id).toBe("fissure:f1");

        // 1 pending invasion + 1 pending alert + 1 ready goal signal + 1 Baro active;
        // Nightwave challenge is intentionally excluded so weekly challenges do not create badge noise.
        expect(
            getBellBadgeCount(summary, {
                baroActive: true,
                sentientActive: false,
            }),
        ).toBe(4);

        // Zero urgent/active items produces zero badge count.
        const emptySummary = buildLiveBellSummary({
            invasions: [],
            alerts: [],
            events: [],
            nightwave: [makeNightwave()],
            opportunities: [genericFissure],
            now,
        });
        expect(
            getBellBadgeCount(emptySummary, {
                baroActive: false,
                sentientActive: false,
            }),
        ).toBe(0);
    });

    it("surfaces urgent Alerts (Catalyst/Reactor/Forma/Exilus) in urgentRewards without double-counting badge", () => {
        const catalystAlert = makeAlert({
            id: "alert-catalyst",
            node: "Helene (Saturn)",
            missionType: "Defense",
            reward: "Orokin Catalyst Blueprint",
            items: ["Orokin Catalyst Blueprint"],
        });

        const summary = buildLiveBellSummary({
            invasions: [],
            alerts: [catalystAlert],
            events: [],
            nightwave: [],
            now,
        });

        expect(summary.urgentRewards).toHaveLength(1);
        expect(summary.urgentRewards[0]).toMatchObject({
            invasionId: "alert:alert-catalyst",
            highlightTag: "Catalyst",
            rewardSummary: "Orokin Catalyst Blueprint",
        });
        expect(getBellBadgeCount(summary, { baroActive: false, sentientActive: false })).toBe(1);
    });

    it("includes Unowned equipment opportunities in goalSignals", () => {
        const unownedBaro = makeOpportunity({
            id: "baro:prisma gorgon",
            category: "baro",
            title: "Baro Ki'Teer · Prisma Gorgon",
            subtitle: "600 Ducats · 50,000 Credits",
            accessState: "ready",
            matchReasons: ["Unowned · Prisma Gorgon"],
        });

        const summary = buildLiveBellSummary({
            invasions: [],
            alerts: [],
            events: [],
            nightwave: [],
            opportunities: [unownedBaro],
            now,
        });

        expect(summary.goalSignals).toHaveLength(1);
        expect(summary.goalSignals[0].reason).toContain("Unowned ·");
    });

    it("exposes structured Alert, Event, Nightwave, and allInvasions details", () => {
        const alert = makeAlert({
            minEnemyLevel: 20,
            maxEnemyLevel: 30,
        });
        const event = makeEvent({
            affiliatedWith: "Solaris United",
        });
        const nightwave = makeNightwave({
            desc: "Kill 150 enemies with Cold damage",
            reputation: 7000,
        });
        const nonUrgentInvasion = makeInvasion({
            id: "inv-credit",
            node: "Gabii (Ceres)",
            vsInfestation: true,
            attackingFaction: "Infested",
            defendingFaction: "Grineer",
            attackerReward: null,
            defenderReward: { asString: "35,000 Credits" },
            completion: 75,
        });
        const urgentInvasion = makeInvasion({
            id: "inv-forma",
            node: "Hydron (Sedna)",
            attackerReward: { asString: "Forma Blueprint" },
            defenderReward: { asString: "3x Fieldron" },
            completion: 40,
        });

        const summary = buildLiveBellSummary({
            invasions: [nonUrgentInvasion, urgentInvasion],
            alerts: [alert],
            events: [event],
            nightwave: [nightwave],
            now,
        });

        expect(summary.allInvasions).toHaveLength(2);
        expect(summary.allInvasions[0]).toMatchObject({
            invasionId: "inv-forma",
            highlightTag: "Forma",
            attacker: "Grineer",
            defender: "Corpus",
            attackerReward: "Forma Blueprint",
            defenderReward: "3x Fieldron",
        });
        expect(summary.allInvasions[1]).toMatchObject({
            invasionId: "inv-credit",
            vsInfestation: true,
            defenderReward: "35,000 Credits",
            highlightTag: null,
        });

        const alertItem = summary.activeItems.find((i) => i.kind === "alert");
        expect(alertItem).toMatchObject({
            node: "Cassini (Saturn)",
            missionType: "Survival",
            faction: "Grineer",
            levelRange: "Lv 20–30",
            reward: "Forma Blueprint",
            categoryLabel: "Alert",
        });

        const eventItem = summary.activeItems.find((i) => i.kind === "event");
        expect(eventItem).toMatchObject({
            node: "Orb Vallis",
            faction: "Solaris United",
            reward: "Opticor Vandal",
            description: "Seal fractures in Orb Vallis",
            categoryLabel: "Event",
        });

        const nwItem = summary.activeItems.find((i) => i.kind === "nightwave");
        expect(nwItem).toMatchObject({
            reputation: 7000,
            description: "Kill 150 enemies with Cold damage",
            categoryLabel: "Elite Weekly",
        });
    });

    it("formats countdown durations cleanly", () => {
        expect(formatBellExpiry("2026-12-19T11:00:00.000Z", now)).toBe("Expired");
        expect(formatBellExpiry("2026-12-19T12:05:30.000Z", now)).toBe("5m 30s");
        expect(formatBellExpiry("2026-12-19T14:15:00.000Z", now)).toBe("2h 15m");
        expect(formatBellExpiry("2026-12-21T15:00:00.000Z", now)).toBe("2d 3h");
    });
});
