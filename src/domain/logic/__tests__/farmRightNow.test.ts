import { describe, expect, it } from "vitest";
import { buildFarmRightNowMatches } from "../farmRightNow";

const future = new Date(Date.now() + 60 * 60_000).toISOString();

describe("Farm Right Now matching", () => {
    it("ranks needed fissure tiers and annotates Storm and Steel Path", () => {
        const matches = buildFarmRightNowMatches({
            now: Date.now(),
            requiredRelicTiers: ["Neo"],
            snapshot: {
                fissures: [{ id: "f1", node: "Hydron (Sedna)", missionType: "Defense", tier: "Neo", expiry: future, activation: "", isStorm: true, isHard: true }],
                invasions: [],
                syndicateMissions: [],
            },
        });
        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({
            kind: "fissure",
            badge: "Neo · Defense · Void Storm · Steel Path",
            isStorm: true,
            isHard: true,
            starChartNodeId: "node:mr/sedna/hydron",
        });
    });

    it("counts distinct Neo Relic goals and verifies Star Chart node existence", () => {
        const matches = buildFarmRightNowMatches({
            now: Date.now(),
            requiredSources: [
                { sourceId: "data:relic/neo/n22", sourceLabel: "Neo N22 Relic" },
                { sourceId: "data:relic/neo/a11", sourceLabel: "Neo A11 Relic" },
            ],
            snapshot: {
                fissures: [
                    { id: "f-unknown", node: "Mystery Node (Nowhere)", missionType: "Capture", tier: "Neo", expiry: future, activation: "", isStorm: false, isHard: false },
                ],
                invasions: [],
                syndicateMissions: [],
            },
        });
        expect(matches).toHaveLength(1);
        expect(matches[0].why).toBe("Matches 2 Neo Relic goals");
        expect(matches[0].starChartNodeId).toBeUndefined();
    });

    it("matches active syndicate bounties whose reward pool matches a goal item", () => {
        const matches = buildFarmRightNowMatches({
            now: Date.now(),
            goalItems: [{ name: "Augur Secrets", remaining: 1 }],
            snapshot: {
                fissures: [],
                invasions: [],
                syndicateMissions: [
                    {
                        id: "ostron-1",
                        syndicate: "Ostrons",
                        nodes: ["Cetus (Earth)"],
                        expiry: future,
                        activation: "",
                        jobs: [{ id: "j1", expiry: future, type: "Bounty", enemyLevels: [30, 50], standingStages: [1000], minMR: 0, rewardPool: ["Augur Secrets", "Breath of the Eidolon"] }],
                    },
                ],
            },
        });
        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({
            kind: "bounty",
            badge: "Ostrons",
            why: "Matches Augur Secrets",
        });
    });

    it("matches goal resources and universal Invasion blueprints", () => {
        const matches = buildFarmRightNowMatches({
            now: Date.now(),
            goalItems: [{ name: "Fieldron", remaining: 2 }],
            snapshot: {
                fissures: [],
                syndicateMissions: [],
                invasions: [
                    { id: "i1", node: "Coba (Earth)", completed: false, attackerReward: { asString: "Fieldron Blueprint" }, defenderReward: null },
                    { id: "i2", node: "Ara (Mars)", completed: false, attackerReward: { asString: "Orokin Catalyst Blueprint" }, defenderReward: null },
                    { id: "i3", node: "War (Mars)", completed: false, attackerReward: { asString: "Detonite Injector" }, defenderReward: null },
                ],
            },
        });
        expect(matches).toHaveLength(2);
        expect(matches.map((match) => match.why)).toEqual(["Drops Fieldron Blueprint", "Drops Orokin Catalyst Blueprint"]);
    });

    it("caps the default result list and ignores expired entries", () => {
        const matches = buildFarmRightNowMatches({
            requiredRelicTiers: ["Lith"],
            snapshot: {
                fissures: [
                    { id: "expired", node: "A", missionType: "Capture", tier: "Lith", expiry: new Date(Date.now() - 1000).toISOString(), activation: "", isStorm: false, isHard: false },
                    { id: "a", node: "A", missionType: "Capture", tier: "Lith", expiry: future, activation: "", isStorm: false, isHard: false },
                    { id: "b", node: "B", missionType: "Capture", tier: "Lith", expiry: future, activation: "", isStorm: false, isHard: false },
                    { id: "c", node: "C", missionType: "Capture", tier: "Lith", expiry: future, activation: "", isStorm: false, isHard: false },
                    { id: "d", node: "D", missionType: "Capture", tier: "Lith", expiry: future, activation: "", isStorm: false, isHard: false },
                ],
                invasions: [],
                syndicateMissions: [],
            },
        });
        expect(matches).toHaveLength(3);
        expect(matches.some((match) => match.id.includes("expired"))).toBe(false);
    });
});
