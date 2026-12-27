import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isNightwaveSeason, resolveProfileSyndicate } from "../accountRegistry";
import { SY } from "../../ids/syndicateIds";
import { FACTION_SIGIL_RANKS } from "../../catalog/syndicates/factionAugmentRanks";
import { getRankTitle } from "../../catalog/syndicates/rankTitles";
import { isChallengeProgressComplete } from "../../account/challengeIdentity";

describe("profile syndicate identity", () => {
    it("resolves profile aliases with trimming and case folding", () => {
        expect(resolveProfileSyndicate(" Ostrons ")?.id).toBe(SY.OSTRON);
        expect(resolveProfileSyndicate("OSTRONS")?.id).toBe(SY.OSTRON);
    });

    it("resolves Ostrons and historical Nightwave seasons from external/profile-sample.json", () => {
        const samplePath = new URL("../../../../external/profile-sample.json", import.meta.url);
        const sample = JSON.parse(readFileSync(samplePath, "utf8")) as { syndicates?: Array<{ name: string }> };
        const names = (sample.syndicates ?? []).map((s) => s.name);

        expect(names).toContain("Ostrons");
        expect(resolveProfileSyndicate("Ostrons")?.id).toBe(SY.OSTRON);
        expect(names).toContain("The Emissary");
        expect(names).toContain("Intermission III");
        expect(isNightwaveSeason("The Emissary")).toBe(true);
        expect(isNightwaveSeason("Intermission III")).toBe(true);
        expect(isNightwaveSeason("Nora's Mix II")).toBe(true);
    });

    it("keeps faction offer titles in parity with canonical rank titles and includes Necraloid Rank 0", () => {
        for (const offer of FACTION_SIGIL_RANKS) {
            expect(offer.title).toBe(getRankTitle(offer.syndicateId, offer.rank));
        }
        expect(getRankTitle(SY.NECRALOID, 0)).toBe("Neutral");
    });

    it("requires explicit completion when a challenge omits its required count", () => {
        const challenge = { uniqueName: "/Lotus/Types/Challenges/ApplyMod", requiredCount: 0 };
        expect(isChallengeProgressComplete(challenge, { [challenge.uniqueName]: 1 }, {})).toBe(false);
        expect(isChallengeProgressComplete(challenge, { [challenge.uniqueName]: 1 }, { [challenge.uniqueName]: true })).toBe(true);
        expect(isChallengeProgressComplete(challenge, { [challenge.uniqueName]: 1 }, { [challenge.uniqueName]: false })).toBe(false);
    });
});
