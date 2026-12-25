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

        // 1 pending Forma invasion + 1 pending Forma alert + 1 ready goal signal + 1 Baro active = 4;
        // Nightwave challenge is excluded so weekly challenges do not create badge noise.
        expect(
            getBellBadgeCount(summary, {
                baroActive: true,
            }),
        ).toBe(4);

        // Non-rare alert + Lab Resource invasion do not inflate the Urgent bell badge.
        const calmSummary = buildLiveBellSummary({
            invasions: [makeInvasion({ id: "inv-fieldron", attackerReward: { asString: "3x Fieldron" }, defenderReward: { asString: "3x Detonite Injector" } })],
            alerts: [makeAlert({ id: "alert-credits", reward: "15,000 Credits", items: [] })],
            events: [],
            nightwave: [makeNightwave()],
            opportunities: [genericFissure],
            now,
        });
        expect(calmSummary.urgentRewards).toHaveLength(0);
        expect(
            getBellBadgeCount(calmSummary, {
                baroActive: false,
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
        expect(getBellBadgeCount(summary, { baroActive: false })).toBe(1);
    });

    it("surfaces unowned/unmastered invasion weapon parts and limited events in Urgent and drops completed items from badge count", () => {
        const weaponPartInvasion = makeInvasion({
            id: "inv-snipetron",
            node: "Pallas (Ceres)",
            attackerReward: {
                asString: "Snipetron Vandal Receiver",
                countedItems: [
                    {
                        type: "Snipetron Vandal Receiver",
                        count: 1,
                        uniqueName: "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalReceiver",
                    },
                ],
            },
            defenderReward: { asString: "3x Fieldron" },
        });
        const limitedEvent = makeEvent({ id: "ev-therm" });
        const eventKey = eventCompletionKey(limitedEvent)!;

        // Unowned and unmastered -> Urgent ("Weapon Part") + 1 Limited Event = 2
        const pendingSummary = buildLiveBellSummary({
            invasions: [weaponPartInvasion],
            alerts: [],
            events: [limitedEvent],
            nightwave: [],
            inventory: { counts: {}, quantitySources: { x: "alecaframe" } },
            mastery: { mastered: {} },
            now,
        });
        expect(pendingSummary.urgentRewards).toHaveLength(1);
        expect(pendingSummary.urgentRewards[0]?.highlightTag).toBe("Weapon Part");
        expect(pendingSummary.urgentEvents).toHaveLength(1);
        expect(getBellBadgeCount(pendingSummary, { baroActive: false })).toBe(2);

        // Marking both done drops badge to 0
        const doneSummary = buildLiveBellSummary({
            invasions: [weaponPartInvasion],
            alerts: [],
            events: [limitedEvent],
            nightwave: [],
            inventory: { counts: {}, quantitySources: { x: "alecaframe" } },
            mastery: { mastered: {} },
            now,
            doneInvasions: new Set(["inv-snipetron"]),
            doneEvents: new Set([eventKey]),
        });
        expect(getBellBadgeCount(doneSummary, { baroActive: false })).toBe(0);

        // Already mastered weapon -> not flagged as Urgent weapon part
        const masteredSummary = buildLiveBellSummary({
            invasions: [weaponPartInvasion],
            alerts: [],
            events: [],
            nightwave: [],
            inventory: { counts: {}, quantitySources: { x: "alecaframe" } },
            mastery: { mastered: { "/Lotus/Weapons/Tenno/Rifle/VandalSniperRifle": true } },
            now,
        });
        expect(masteredSummary.urgentRewards).toHaveLength(0);
    });

    it("excludes completed invasions from goalSignals", () => {
        const doneInvasionGoal = makeOpportunity({
            id: "invasion:inv-1",
            category: "invasion",
            title: "Invasion · Cypress (Pluto)",
            matchReasons: ["Goal match · Fieldron"],
        });

        const summary = buildLiveBellSummary({
            invasions: [],
            alerts: [],
            events: [],
            nightwave: [],
            opportunities: [doneInvasionGoal],
            doneInvasions: new Set(["inv-1"]),
            now,
        });
        expect(summary.goalSignals).toHaveLength(0);
    });

    it("keeps goalSignals focused on pinned-goal matches and excludes unpinned vendor Unowned offers and duplicate urgent events", () => {
        const unownedVarzia = makeOpportunity({
            id: "varzia:/Lotus/Weapons/Tenno/Melee/GlaivePrime",
            category: "baro",
            title: "Varzia · Glaive Prime",
            subtitle: "2 Regal Aya · Maroo's Bazaar",
            accessState: "ready",
            matchReasons: ["Unowned · Glaive Prime"],
        });
        const pinnedGoalBaro = makeOpportunity({
            id: "baro:primed flow",
            category: "baro",
            title: "Baro Ki'Teer · Primed Flow",
            subtitle: "350 Ducats · 110,000 Credits",
            accessState: "ready",
            matchReasons: ["Goal match · Primed Flow"],
        });
        const activeEvent = makeEvent({ id: "ev-1" });
        const duplicateEventGoal = makeOpportunity({
            id: "event:ev-1",
            category: "event",
            title: "Thermia Fractures",
            subtitle: "Orb Vallis",
            accessState: "ready",
            matchReasons: ["Goal match · Opticor Vandal"],
        });

        const summary = buildLiveBellSummary({
            invasions: [],
            alerts: [],
            events: [activeEvent],
            nightwave: [],
            opportunities: [unownedVarzia, pinnedGoalBaro, duplicateEventGoal],
            now,
        });

        expect(summary.goalSignals).toHaveLength(1);
        expect(summary.goalSignals[0]?.id).toBe("baro:primed flow");
        expect(summary.urgentEvents).toHaveLength(1);
        // 1 pending event + 1 pinned goal signal = 2 (no Varzia leak, no event double-count)
        expect(getBellBadgeCount(summary, { baroActive: false })).toBe(2);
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
