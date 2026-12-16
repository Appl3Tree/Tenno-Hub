import { describe, expect, it } from "vitest";
import { indexAlecaFrameBountySources, resolveAlecaFrameBountyLocation } from "../alecaFrameBountyIdentity";

describe("AlecaFrame bounty identities", () => {
    const sources = indexAlecaFrameBountySources({
        "data:bounty/deimos/arcana": { label: "Deimos Bounty: Level 30 - 40 Arcana Isolation Vault" },
        "data:bounty/cetus/plague-star": { label: "Cetus Bounty: Level 15 - 25 Plague Star" },
        "data:bounty/zariman/level-50-55-zariman-bounty": { label: "Zariman Bounty: Level 50 - 55 Zariman Bounty" },
        "data:bounty/entratilab/level-55-60-entrati-lab-bounty": { label: "Entrati Lab Reward: Level  55 - 60 Entrati Lab Bounty" },
        "data:bounty/hex/level-55-60-wf1999-bounty": { label: "Hex Reward: Level  55 - 60 WF1999 Bounty" },
    });
    it("preserves the tier and rotation of an exact bounty", () => {
        expect(resolveAlecaFrameBountyLocation("Deimos/Cambion Drift (Level 30 - 40 Arcana Isolation Vault), Rotation B", sources))
            .toEqual({ sourceId: "data:bounty/deimos/arcana", sourceKind: "mission",
                context: { bountyTier: "30 - 40", gameMode: "Arcana Isolation Vault", isEvent: false, rotation: "B" } });
    });
    it("marks event bounties and rejects unknown or ambiguous identities", () => {
        expect(resolveAlecaFrameBountyLocation("Cetus/Plains of Eidolon (Level 15 - 25 Plague Star), Rotation A", sources)?.sourceKind).toBe("event");
        expect(resolveAlecaFrameBountyLocation("Deimos/Cambion Drift (Level 50 - 60 Arcana Isolation Vault)", sources)).toBeNull();
        expect(resolveAlecaFrameBountyLocation("Deimos/Cambion Drift (Level 30 - 40 Arcana Isolation Vault)",
            new Map([["deimos bounty: level 30 - 40 arcana isolation vault", ["a", "b"]]]))).toBeNull();
    });
    it("matches the exact published source family for newer bounty locations", () => {
        expect(resolveAlecaFrameBountyLocation("Zariman/Tuvul Commons (Level 50 - 55 Zariman Bounty), Rotation C", sources)?.sourceId)
            .toBe("data:bounty/zariman/level-50-55-zariman-bounty");
        expect(resolveAlecaFrameBountyLocation("Deimos/Albrecht's Laboratories (Level 55 - 60 Entrati Lab Bounty), Rotation B", sources)?.sourceId)
            .toBe("data:bounty/entratilab/level-55-60-entrati-lab-bounty");
        expect(resolveAlecaFrameBountyLocation("Höllvania/Höllvania (Level 55 - 60 WF1999 Bounty), Rotation A", sources)?.sourceId)
            .toBe("data:bounty/hex/level-55-60-wf1999-bounty");
    });
});
