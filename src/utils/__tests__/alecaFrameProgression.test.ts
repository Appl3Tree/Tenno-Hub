import { describe, expect, it } from "vitest";
import questMap from "../../data/_generated/quest-profile-map.auto.json";
import { parseExplicitAlecaFrameProgression } from "../alecaFrameProgression";

describe("explicit AlecaFrame progression", () => {
    it("imports only exact completed quests and explicit initiated ranks", () => {
        const [path, id] = Object.entries(questMap)[0]!;
        expect(parseExplicitAlecaFrameProgression({
            QuestKeys: [{ ItemType: path, Completed: true }, { ItemType: path, Completed: false },
                { ItemType: "/unknown", Completed: true }],
            Affiliations: [{ Tag: "CetusSyndicate", Title: 3, Initiated: true },
                { Tag: "SolarisSyndicate", Title: 0, Initiated: false },
                { Tag: "VoxSyndicate", Title: 99, Initiated: true }],
            NodeIntrosCompleted: ["node"], ClaimedJunctionChallengeRewards: ["junction"],
            Inventory: [{ ItemType: path }],
        })).toEqual({ completedQuestIds: [id], syndicateRanks: [{ id: "syndicate_ostron", rank: 3 }] });
    });

    it("does not infer completion from introductions, rewards or inventory", () => {
        expect(parseExplicitAlecaFrameProgression({ NodeIntrosCompleted: ["a"], ClaimedJunctionChallengeRewards: ["b"] }))
            .toEqual({ completedQuestIds: [], syndicateRanks: [] });
    });
});
