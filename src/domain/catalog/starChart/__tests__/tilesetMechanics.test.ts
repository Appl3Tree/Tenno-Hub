import { describe, expect, it } from "vitest";
import { STAR_CHART_NODES } from "../nodes";
import { getFactionGuidance, getStarChartNodeFactionGuidance } from "../factionGuidance";
import { getDarkSectorBonuses, getDuviriSpiralDetails, getTilesetMechanics } from "../tilesetMechanics";

function node(id: string) {
    const row = STAR_CHART_NODES.find(candidate => candidate.id === id);
    if (!row) throw new Error(`Missing node ${id}`);
    return row;
}

describe("mission-local mechanics", () => {
    it("does not assign the same weapon Affinity or credit bonus to each Dark Sector on a planet", () => {
        expect(getDarkSectorBonuses("node:mr/phobos/memphis")).toMatchObject({ resourceDropChancePercent: 25, weaponAffinity: { kind: "Melee", percent: 13 } });
        expect(getDarkSectorBonuses("node:mr/phobos/zeugma")).toMatchObject({ resourceDropChancePercent: 25, weaponAffinity: { kind: "Rifles", percent: 13 } });
        expect(getDarkSectorBonuses("node:mr/uranus/ur")).toMatchObject({ baseCredits: 3900, bonusCredits: 16000, weaponAffinity: { kind: "Pistols", percent: 13 } });
        expect(getDarkSectorBonuses("node:mr/uranus/assur")).toMatchObject({ baseCredits: 3400, weaponAffinity: { kind: "Melee", percent: 13 } });
        expect(getDarkSectorBonuses("node:mr/earth/e-prime")).toBeUndefined();
    });

    it("does not apply Derelict Vault rules to the Drift or the Laboratories", () => {
        expect(getTilesetMechanics(node("node:mr/deimos/horend")).map(row => row.id)).toContain("orokin-vault");
        expect(getTilesetMechanics(node("node:mr/deimos/armatus")).map(row => row.id)).toEqual(["lab-voca"]);
        expect(getTilesetMechanics(node("node:mr/deimos/cambion-drift"))).toEqual([]);
        expect(getTilesetMechanics(node("node:hub/deimos/sanctum-anatomica"))).toEqual([]);
    });

    it("separates a Spiral's landmarks and narrator from travel once they change", () => {
        const joy = getDuviriSpiralDetails("Joy Spiral");
        const sorrow = getDuviriSpiralDetails(" sorrow ");
        expect(joy?.narrator).toBe("Mathila");
        expect(joy?.presentCourtiers.map(row => row.name)).not.toContain("Mathila");
        expect(joy?.pointsOfInterest).not.toContain("Kullervo's Hold");
        expect(sorrow?.pointsOfInterest).toEqual(["Archarbor", "Kullervo's Hold"]);
        expect(sorrow?.presentCourtiers).toContainEqual({ name: "Mathila", location: "Mathila's Farm" });
        expect(getDuviriSpiralDetails("expired")).toBeUndefined();
        expect(getTilesetMechanics(node("node:duviri/isleweaver")).map(row => row.id)).toEqual(["isleweaver-no-spiral"]);
    });
});

describe("faction guidance", () => {
    it("does not substitute a generic Sentient or Anarch resistance for a Tau faction", () => {
        expect(getFactionGuidance(" Fornax Drowners ")?.modifiers).toEqual({ cold: 0.5, electricity: 0.5, toxin: -0.5 });
        expect(getFactionGuidance("Sump Dazannah")?.modifiers).toEqual({ impact: 0.5, tau: 0.5, radiation: -0.5 });
        expect(getFactionGuidance("Anarchs")?.modifiers.tau).toBeUndefined();
        expect(getFactionGuidance("Sentient")?.modifiers.electricity).toBeUndefined();
    });

    it("only switches a dynamic node's faction recommendations with a supported observation", () => {
        const zariman = node("node:mr/zariman/tuvul-commons");
        expect(getStarChartNodeFactionGuidance(zariman)).toBeUndefined();
        expect(getStarChartNodeFactionGuidance(zariman, "Corpus")?.modifiers).toMatchObject({ magnetic: 0.5, puncture: 0.5 });
        expect(getStarChartNodeFactionGuidance(zariman, "Crossfire")).toBeUndefined();
        expect(getStarChartNodeFactionGuidance(node("node:mr/deimos/cambion-drift"))?.faction).toBe("Deimos Infested");
    });
});
