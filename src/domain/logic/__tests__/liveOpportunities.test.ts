import { describe, expect, it } from "vitest";
import { getRelicInventoryIds } from "../../items/relicInventory";
import { PR } from "../../ids/prereqIds";
import {
    buildLiveOpportunities,
    buildWorldStateOpportunityIndex,
    type LiveOpportunityInput,
} from "../liveOpportunities";
import type { WorldStateData, WorldStateSnapshot } from "../../../lib/worldStateCache";

const NOW = Date.parse("2026-12-19T12:00:00.000Z");
const ACTIVE_START = "2026-12-19T11:00:00.000Z";
const ACTIVE_END = "2026-12-19T13:00:00.000Z";
const EMPTY_COUNTS: Record<string, number> = {};

function data(overrides: Partial<WorldStateData> = {}): WorldStateData {
    return {
        buildLabel: "test",
        apiTimestamp: ACTIVE_START,
        alertsApiTimestamp: ACTIVE_START,
        alerts: [],
        fissures: [],
        invasions: [],
        events: [],
        sortie: null,
        archonHunt: null,
        nightwave: null,
        voidTrader: null,
        voidTraders: [],
        vaultTrader: null,
        cetusCycle: null,
        vallisCycle: null,
        cambionCycle: null,
        zarimanCycle: null,
        earthCycle: null,
        duviriCycle: null,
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
        ...overrides,
    };
}

function input(snapshotData: WorldStateData | null, overrides: Partial<LiveOpportunityInput> = {}): LiveOpportunityInput {
    const snapshot: WorldStateSnapshot | null = snapshotData === null
        ? null
        : { data: snapshotData, fetchedAt: NOW, isLoading: false, isRefreshing: false, error: null };
    return {
        snapshot,
        now: NOW,
        goals: [],
        inventory: { counts: EMPTY_COUNTS },
        completedPrereqs: {},
        starChartCompletedNodes: {},
        spoilerProtectionEnabled: false,
        masteryRank: 12,
        ...overrides,
    };
}

const primePart = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/AkstilettoPrimeBarrel";

describe("live opportunities", () => {
    it("matches a goal Prime part to a fissure and reports owned relics", () => {
        const relicIds = getRelicInventoryIds("data:relic/axi/a1");
        const opportunities = buildLiveOpportunities(input(data({
            fissures: [{
                id: "fissure-axi", node: "Hepit (Void)", nodeKey: "", missionType: "Capture", missionTypeKey: "Capture",
                enemyKey: "Corrupted", tier: "Axi", tierNum: 4, activation: ACTIVE_START, expiry: ACTIVE_END,
                eta: "", isStorm: false, isHard: false, enemy: "Corrupted", expired: false,
            }],
        }), {
            goals: [{ id: "goal-barrel", catalogId: primePart, isActive: true, type: "item" }],
            inventory: { counts: { [relicIds[0]!]: 2, [relicIds[1]!]: 1 } },
        }));
        expect(opportunities).toHaveLength(1);
        expect(opportunities[0]?.accessState).toBe("ready");
        expect(opportunities[0]?.targetPage).toBe("relic_planner");
        expect(opportunities[0]?.matchReasons).toContain("1 goal relic · 3 owned");
        expect(buildWorldStateOpportunityIndex(opportunities).byFissureId["fissure-axi"]?.labels).toEqual(["Relic Match", "Owned relics"]);
    });

    it("locks a matching Steel Path fissure unless Steel Path is unlocked", () => {
        const steelFissure = {
            id: "fissure-sp", node: "Kronia (Saturn)", nodeKey: "", missionType: "Survival", missionTypeKey: "Survival",
            enemyKey: "Corrupted", tier: "Axi", tierNum: 4, activation: ACTIVE_START, expiry: ACTIVE_END,
            eta: "", isStorm: false, isHard: true, enemy: "Corrupted", expired: false,
        };
        const locked = buildLiveOpportunities(input(data({ fissures: [steelFissure] }), {
            goals: [{ catalogId: primePart, isActive: true }],
        }));
        expect(locked[0]?.accessState).toBe("locked");
        expect(locked[0]?.lockReason).toBe("Requires Steel Path");

        const unlocked = buildLiveOpportunities(input(data({ fissures: [steelFissure] }), {
            goals: [{ catalogId: primePart, isActive: true }],
            completedPrereqs: { [PR.ACTIVITY_STEEL_PATH]: true },
        }));
        expect(unlocked[0]?.accessState).toBe("ready");
        expect(unlocked[0]?.lockReason).toBeUndefined();
    });

    it("matches Omnia fissures when active goals need standard relics and excludes Requiem-only goals", () => {
        const relicIds = getRelicInventoryIds("data:relic/axi/a1");
        const omniaFissure = {
            id: "fissure-omnia", node: "Yuvarium (Lua)", nodeKey: "", missionType: "Conjunction Survival", missionTypeKey: "Survival",
            enemyKey: "Corrupted", tier: "Omnia", tierNum: 6, activation: ACTIVE_START, expiry: ACTIVE_END,
            eta: "", isStorm: false, isHard: false, enemy: "Corrupted", expired: false,
        };
        const opportunities = buildLiveOpportunities(input(data({
            fissures: [omniaFissure],
        }), {
            goals: [{ catalogId: primePart, isActive: true }],
            inventory: { counts: { [relicIds[0]!]: 4 } },
        }));
        expect(opportunities).toHaveLength(1);
        expect(opportunities[0]?.matchReasons).toContain("1 goal relic · 4 owned");
        expect(opportunities[0]?.matchReasons).toContain("Omnia cracks any standard relic");

        const requiemOnly = buildLiveOpportunities(input(data({
            fissures: [omniaFissure],
        }), {
            goals: [{ catalogId: "items:/Lotus/Upgrades/Mods/Immortal/ImmortalOneMod", isActive: true }],
        }));
        const omniaMatch = requiemOnly.find((opp) => opp.id === "fissure:fissure-omnia");
        expect(omniaMatch?.matchReasons.some((r) => r.includes("goal relic"))).toBeFalsy();
    });

    it("matches invasion rewards to goal ingredients, unowned weapon parts, and Forma", () => {
        const opportunities = buildLiveOpportunities(input(data({
            invasions: [
                {
                    id: "invasion-goal", node: "Cypress (Pluto)", nodeKey: "", desc: "Resource conflict",
                    attackingFaction: "Corpus", defendingFaction: "Grineer", completion: 20, count: 20, requiredRuns: 100,
                    completed: false, eta: "", vsInfestation: false, isAttackerWinning: true, rewardTypes: [],
                    attackerReward: { asString: "Fieldron x3", items: ["Fieldron"], countedItems: [{ type: "Fieldron", count: 3 }] },
                    defenderReward: { asString: "Forma Blueprint", items: ["Forma Blueprint"], countedItems: [] },
                },
                {
                    id: "invasion-weapon", node: "Adaro (Sedna)", nodeKey: "", desc: "Weapon part conflict",
                    attackingFaction: "Grineer", defendingFaction: "Corpus", completion: 50, count: 50, requiredRuns: 100,
                    completed: false, eta: "", vsInfestation: false, isAttackerWinning: false, rewardTypes: [],
                    attackerReward: { asString: "Dera Vandal Barrel", items: ["Dera Vandal Barrel"], countedItems: [] },
                    defenderReward: { asString: "Detonite Injector x3", items: ["Detonite Injector"], countedItems: [] },
                },
            ],
        }), {
            goals: [{ catalogId: "items:/Lotus/Types/Items/Fieldron", name: "Fieldron", isActive: true, type: "item" }],
        }));

        expect(opportunities).toHaveLength(2);
        const index = buildWorldStateOpportunityIndex(opportunities);
        expect(index.byInvasionId["invasion-goal"]?.labels).toEqual(["Goal match"]);
        expect(index.byInvasionId["invasion-goal"]?.matchReasons).toContain("Goal match · Fieldron");
        expect(index.byInvasionId["invasion-goal"]?.matchReasons).toContain("Unowned · Forma Blueprint");
        // Detonite Injector is goal-only so it does not trigger without a Detonite Injector goal,
        // while Dera Vandal Barrel triggers as an unowned invasion weapon part.
        expect(index.byInvasionId["invasion-weapon"]?.labels).toEqual(["Unowned"]);
        expect(index.byInvasionId["invasion-weapon"]?.matchReasons).toEqual(["Unowned · Dera Vandal Barrel"]);

        // Owning built Forma must not falsely treat Forma Blueprint as owned.
        const builtFormaOnly = buildLiveOpportunities(input(data({
            invasions: [
                {
                    id: "invasion-forma-bp", node: "Hydron (Sedna)", nodeKey: "", desc: "Conflict",
                    attackingFaction: "Grineer", defendingFaction: "Corpus", completion: 10, count: 10, requiredRuns: 100,
                    completed: false, eta: "", vsInfestation: false, isAttackerWinning: true, rewardTypes: [],
                    attackerReward: { asString: "Forma Blueprint", items: ["Forma Blueprint"], countedItems: [] },
                    defenderReward: null,
                },
            ],
        }), {
            inventory: { counts: { "items:/Lotus/Types/Items/MiscItems/Forma": 5 } },
        }));
        expect(builtFormaOnly.find((opp) => opp.id === "invasion:invasion-forma-bp")?.matchReasons).toContain("Unowned · Forma Blueprint");
    });

    it("marks active Baro goal and unowned offers, but skips owned and cosmetic items", () => {
        const opportunities = buildLiveOpportunities(input(data({
            voidTrader: {
                active: true, character: "Baro Ki'Teer", location: "Relay", inventory: [
                    { item: "Primed Target Cracker", ducats: 400, credits: 150000 },
                    { item: "Primed Pressure Point", ducats: 385, credits: 300000 },
                    { item: "Primed Flow", ducats: 350, credits: 110000 },
                    { item: "Ki'Teer Sekhara", ducats: 400, credits: 200000 },
                ], activation: ACTIVE_START, expiry: ACTIVE_END, completed: false, schedule: [],
            },
        }), {
            goals: [{ catalogId: "mods:/Lotus/Upgrades/Mods/Pistol/Expert/WeaponCritDamageModExpert", name: "Primed Target Cracker", isActive: true, type: "mod" }],
            inventory: {
                counts: {},
                modRanks: { "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarPowerMaxModExpert": 10 },
            },
        }));

        const index = buildWorldStateOpportunityIndex(opportunities);
        expect(index.byBaroItem["primed target cracker"]?.labels).toEqual(["Goal match"]);
        expect(index.byBaroItem["primed pressure point"]?.labels).toEqual(["Unowned"]);
        expect(index.byBaroItem["primed flow"]).toBeUndefined();
        expect(index.byBaroItem["ki teer sekhara"]).toBeUndefined();
    });

    it("hides spoiler-gated Tau and Duviri activities when spoiler protection is enabled", () => {
        const opportunities = buildLiveOpportunities(input(data({
            alerts: [{
                id: "tau-alert", description: "Hidden alert", activation: ACTIVE_START, expiry: ACTIVE_END,
                node: "Tau Proxima", nodeRegion: "tau", missionType: "Survival", faction: "Sentient",
                minEnemyLevel: 1, maxEnemyLevel: 5, reward: "Fieldron", credits: 0, items: ["Fieldron"],
            }],
            duviriCycle: {
                state: "joy",
                expiry: ACTIVE_END,
                choices: [{ category: "normal", categoryKey: "NORMAL", choices: ["Ash"] }],
            },
        }), {
            goals: [
                { catalogId: "items:/Lotus/Types/Items/Fieldron", name: "Fieldron", isActive: true },
                { catalogId: "items:/Lotus/Powersuits/Ninja/Ash", name: "Ash", isActive: true },
            ],
            spoilerProtectionEnabled: true,
        }));
        expect(opportunities).toHaveLength(0);
    });

    it("marks Duviri Circuit locked with quest unlock reason when spoiler protection is off and quest is incomplete", () => {
        const opportunities = buildLiveOpportunities(input(data({
            duviriCycle: {
                state: "anger",
                expiry: ACTIVE_END,
                choices: [{ category: "normal", categoryKey: "NORMAL", choices: ["Ash"] }],
            },
        }), {
            goals: [{ catalogId: "items:/Lotus/Powersuits/Ninja/Ash", name: "Ash", isActive: true }],
            spoilerProtectionEnabled: false,
            completedPrereqs: {},
        }));
        expect(opportunities).toHaveLength(1);
        expect(opportunities[0]?.category).toBe("duviri");
        expect(opportunities[0]?.accessState).toBe("locked");
        expect(opportunities[0]?.lockReason).toBe("Requires quest unlock");
    });

    it("falls back to general high-value live activities when no goals are pinned", () => {
        const opportunities = buildLiveOpportunities(input(data({
            alerts: [{
                id: "alert-potato", description: "Gift of the Lotus", activation: ACTIVE_START, expiry: ACTIVE_END,
                node: "Hydron (Sedna)", nodeRegion: undefined, missionType: "Defense", faction: "Grineer",
                reward: "Orokin Catalyst Blueprint", credits: 10000, items: ["Orokin Catalyst Blueprint"],
            }],
            fissures: [{
                id: "fissure-lith", node: "Earth (E Prime)", nodeKey: "", missionType: "Exterminate", missionTypeKey: "Exterminate",
                enemyKey: "Grineer", tier: "Lith", tierNum: 1, activation: ACTIVE_START, expiry: ACTIVE_END,
                eta: "", isStorm: false, isHard: false, enemy: "Grineer", expired: false,
            }],
        })));
        expect(opportunities.length).toBeGreaterThanOrEqual(2);
        expect(opportunities[0]?.id).toBe("alert:alert-potato");
        expect(opportunities[0]?.accessState).toBe("ready");
    });

    it("builds Varzia Prime Resurgence opportunities for goal matches and unowned stock", () => {
        const opportunities = buildLiveOpportunities(input(data({
            vaultTrader: {
                active: true,
                character: "Varzia",
                location: "Maroo's Bazaar",
                activation: ACTIVE_START,
                expiry: ACTIVE_END,
                inventory: [
                    { uniqueName: "/Lotus/Weapons/Tenno/Prime/BratonPrime", item: "Braton Prime" },
                    { uniqueName: "/Lotus/Powersuits/Prime/NyxPrime", item: "Nyx Prime" },
                ],
            },
        }), {
            goals: [{ catalogId: "items:/Lotus/Powersuits/Prime/NyxPrime", name: "Nyx Prime", isActive: true }],
            inventory: { counts: { "items:/Lotus/Weapons/Tenno/Prime/BratonPrime": 1 } },
        }));

        const nyxOpp = opportunities.find((o) => o.id === "varzia:/Lotus/Powersuits/Prime/NyxPrime");
        expect(nyxOpp).toBeDefined();
        expect(nyxOpp?.matchReasons).toContain("Matches active goal");
        expect(opportunities.some((o) => o.id === "varzia:/Lotus/Weapons/Tenno/Prime/BratonPrime")).toBe(false);
    });

    it("locks Void Storm fissures when Railjack is not unlocked", () => {
        const opportunities = buildLiveOpportunities(input(data({
            fissures: [{
                id: "storm-1",
                node: "Earth Proxima (Sover Strait)",
                nodeKey: "SolNode901",
                missionType: "Skirmish",
                missionTypeKey: "MT_SKIRMISH",
                enemyKey: "Grineer",
                tier: "Lith",
                tierNum: 1,
                activation: ACTIVE_START,
                expiry: ACTIVE_END,
                eta: "",
                isStorm: true,
                isHard: false,
                enemy: "Grineer",
                expired: false,
            }],
        }), {
            goals: [{ catalogId: "items:/Lotus/Types/Items/Primes/LithGoal", name: "Lith Goal", primeTier: "Lith", isActive: true }],
            completedPrereqs: {},
        }));

        expect(opportunities).toHaveLength(1);
        expect(opportunities[0]?.accessState).toBe("locked");
        expect(opportunities[0]?.lockReason).toContain("Railjack");
    });

    it("returns no opportunities for a null or empty snapshot", () => {
        expect(buildLiveOpportunities(input(null))).toEqual([]);
        expect(buildLiveOpportunities(input(data()))).toEqual([]);
    });

    it("stops matching live fissures for a goal already covered by inventory.foundryCounts", () => {
        const axiFissure = {
            id: "fissure-axi-pending",
            node: "Hepit (Void)",
            nodeKey: "",
            missionType: "Capture",
            missionTypeKey: "Capture",
            enemyKey: "Corrupted",
            tier: "Axi",
            tierNum: 4,
            activation: ACTIVE_START,
            expiry: ACTIVE_END,
            eta: "",
            isStorm: false,
            isHard: false,
            enemy: "Corrupted",
            expired: false,
        };
        const rhinoPrime = "items:/Lotus/Powersuits/Rhino/RhinoPrime";
        const withoutPending = buildLiveOpportunities(input(data({ fissures: [axiFissure] }), {
            goals: [{ id: "goal-rhino", catalogId: rhinoPrime, isActive: true, type: "item" }],
            inventory: { counts: {} },
        }));
        expect(withoutPending[0]?.matchReasons.some((reason) => reason.includes("goal relic"))).toBe(true);

        const withPending = buildLiveOpportunities(input(data({ fissures: [axiFissure] }), {
            goals: [{ id: "goal-rhino", catalogId: rhinoPrime, isActive: true, type: "item" }],
            inventory: { counts: {}, foundryCounts: { [rhinoPrime]: 1 } },
        }));
        expect(withPending[0]?.matchReasons.some((reason) => reason.includes("goal relic"))).toBe(false);
    });
});
