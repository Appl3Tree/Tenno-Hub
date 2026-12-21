import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { NightwaveAct } from "../../../lib/worldStateCache";
import {
    NIGHTWAVE_STANDING_PER_TIER,
    NightwaveChallengeOptimizer,
    buildNightwaveSessionPlan,
    classifyNightwaveAct,
    cleanNightwaveText,
} from "../NightwaveChallengeOptimizer";

function makeAct(overrides: Partial<NightwaveAct> & { id: string; title: string; desc: string }): NightwaveAct {
    return {
        isDaily: false,
        isElite: false,
        isPermanent: false,
        reputation: 4_500,
        expiry: "2026-12-28T00:00:00.000Z",
        ...overrides,
    };
}

describe("NightwaveChallengeOptimizer", () => {
    it("cleans DE damage markup and classifies deterministic activity tags", () => {
        const heatAct = makeAct({
            id: "nw-heat",
            title: "Arsonist",
            desc: "Kill 150 Enemies with <DT_FIRE>Heat Damage.",
            isDaily: true,
            reputation: 1_000,
        });
        const classified = classifyNightwaveAct(heatAct);
        expect(cleanNightwaveText(heatAct.desc)).toBe("Kill 150 Enemies with Heat Damage.");
        expect(classified.tags).toContain("elemental_damage");
        expect(classified.elements).toEqual(["Heat"]);
        expect(classified.effortTier).toBe("quick");
        expect(classified.reputation).toBe(1_000);
    });

    it("preserves exact upstream challenge reputation values without hardcoding", () => {
        const challenges: NightwaveAct[] = [
            makeAct({
                id: "nw-custom-daily",
                title: "Agent",
                desc: "Complete a Mission.",
                isDaily: true,
                reputation: 1_500,
            }),
            makeAct({
                id: "nw-custom-elite",
                title: "Speedster",
                desc: "Finish a Capture mission in less than 90 seconds",
                isElite: true,
                reputation: 9_000,
            }),
        ];

        const plan = buildNightwaveSessionPlan(challenges, []);
        expect(plan.totalRemainingStanding).toBe(10_500);
        expect(plan.tiersGained).toBe(1);
        expect(plan.standingIntoNextTier).toBe(500);
        expect(plan.rankedActs[0]?.id).toBe("nw-custom-elite");
        expect(plan.rankedActs[0]?.reputation).toBe(9_000);
    });

    it("computes 10,000-standing tier math including in-tier progress and cumulative rawStanding normalization", () => {
        expect(NIGHTWAVE_STANDING_PER_TIER).toBe(10_000);

        const challenges: NightwaveAct[] = [
            makeAct({
                id: "nw-1",
                title: "Eliminator",
                desc: "Complete 3 Exterminate missions.",
                reputation: 4_500,
            }),
            makeAct({
                id: "nw-2",
                title: "Eximus Executioner",
                desc: "Kill 30 Eximus.",
                isElite: true,
                reputation: 7_000,
            }),
            makeAct({
                id: "nw-3",
                title: "Arsonist",
                desc: "Kill 150 Enemies with Heat Damage.",
                isDaily: true,
                reputation: 1_000,
            }),
        ];

        const fromZero = buildNightwaveSessionPlan(challenges, [], 0);
        expect(fromZero.totalRemainingStanding).toBe(12_500);
        expect(fromZero.tiersGained).toBe(1);
        expect(fromZero.standingIntoNextTier).toBe(2_500);
        expect(fromZero.standingNeededForNextTier).toBe(7_500);

        const fromMidTier = buildNightwaveSessionPlan(challenges, [], 8_000);
        expect(fromMidTier.currentStandingInTier).toBe(8_000);
        expect(fromMidTier.projectedStandingAfterAll).toBe(20_500);
        expect(fromMidTier.tiersGained).toBe(2);
        expect(fromMidTier.standingIntoNextTier).toBe(500);

        const fromRawCoordinate = buildNightwaveSessionPlan(challenges, [], 318_000);
        expect(fromRawCoordinate.currentStandingInTier).toBe(8_000);
        expect(fromRawCoordinate.tiersGained).toBe(2);
    });

    it("detects Multi-Act Overlap Combos stackable in a single Void Fissure Exterminate run and respects weapon-exclusivity conflicts", () => {
        const challenges: NightwaveAct[] = [
            makeAct({
                id: "nw-elem",
                title: "Arsonist",
                desc: "Kill 150 Enemies with <DT_FIRE>Heat Damage.",
                isDaily: true,
                reputation: 1_000,
            }),
            makeAct({
                id: "nw-primary",
                title: "Mow Them Down",
                desc: "Kill 150 Enemies with a Primary Weapon.",
                isDaily: true,
                reputation: 1_000,
            }),
            makeAct({
                id: "nw-eximus",
                title: "Eximus Executioner",
                desc: "Kill 30 Eximus.",
                isElite: true,
                reputation: 7_000,
            }),
            makeAct({
                id: "nw-kills",
                title: "Warning Shot",
                desc: "Kill 200 Enemies.",
                isDaily: true,
                reputation: 1_000,
            }),
            makeAct({
                id: "nw-fissure",
                title: "Unlock Relics",
                desc: "Unlock 3 Relics",
                reputation: 4_500,
            }),
            makeAct({
                id: "nw-ext",
                title: "Eliminator",
                desc: "Complete 3 Exterminate missions.",
                reputation: 4_500,
            }),
            makeAct({
                id: "nw-melee-only",
                title: "Swordsman",
                desc: "Complete a Mission with only a Melee Weapon equipped",
                isDaily: true,
                reputation: 1_000,
            }),
            makeAct({
                id: "nw-foundry",
                title: "Builder's Touch",
                desc: "Claim an item from your Foundry.",
                isDaily: true,
                reputation: 1_000,
            }),
        ];

        const plan = buildNightwaveSessionPlan(challenges, []);
        expect(plan.overlapCombos.length).toBeGreaterThan(0);

        const topCombo = plan.overlapCombos[0]!;
        expect(topCombo.label).toContain("Void Fissure Exterminate");
        expect(topCombo.actIds).toEqual(
            expect.arrayContaining(["nw-elem", "nw-primary", "nw-eximus", "nw-kills", "nw-fissure", "nw-ext"]),
        );
        expect(topCombo.actIds).not.toContain("nw-melee-only");
        expect(topCombo.actIds).not.toContain("nw-foundry");
        expect(topCombo.combinedStanding).toBe(19_000);
        expect(topCombo.loadoutHint).toContain("Primary");
        expect(topCombo.loadoutHint).toContain("Heat");

        for (const combo of plan.overlapCombos) {
            const hasMeleeOnly = combo.actIds.includes("nw-melee-only");
            const hasPrimaryKills = combo.actIds.includes("nw-primary");
            expect(hasMeleeOnly && hasPrimaryKills).toBe(false);
        }
    });

    it("separates open-world zones so Orb Vallis and Plains of Eidolon acts do not merge into one run", () => {
        const challenges: NightwaveAct[] = [
            makeAct({
                id: "nw-plains",
                title: "Earth Bounty Hunter",
                desc: "Complete 5 Bounties in the Plains of Eidolon.",
                reputation: 4_500,
            }),
            makeAct({
                id: "nw-vallis",
                title: "Venus Miner",
                desc: "Mine 6 Rare Gems or Ore in the Orb Vallis.",
                reputation: 4_500,
            }),
        ];

        const plan = buildNightwaveSessionPlan(challenges, []);
        expect(plan.overlapCombos).toEqual([]);
    });

    it("filters out completed acts from remaining standing, rankings, and combos", () => {
        const challenges: NightwaveAct[] = [
            makeAct({
                id: "nw-1",
                title: "Eliminator",
                desc: "Complete 3 Exterminate missions.",
                reputation: 4_500,
            }),
            makeAct({
                id: "nw-2",
                title: "Unlock Relics",
                desc: "Unlock 3 Relics",
                reputation: 4_500,
            }),
            makeAct({
                id: "nw-3",
                title: "Eximus Executioner",
                desc: "Kill 30 Eximus.",
                isElite: true,
                reputation: 7_000,
            }),
        ];

        const plan = buildNightwaveSessionPlan(challenges, new Set(["nw-1", "nw-3"]), 6_000);
        expect(plan.completedActsCount).toBe(2);
        expect(plan.remainingActsCount).toBe(1);
        expect(plan.earnedStanding).toBe(11_500);
        expect(plan.totalRemainingStanding).toBe(4_500);
        expect(plan.tiersGained).toBe(1);
        expect(plan.standingIntoNextTier).toBe(500);
        expect(plan.rankedActs.map((a) => a.id)).toEqual(["nw-2"]);
        expect(plan.overlapCombos).toEqual([]);
    });

    it("handles empty challenge lists and all-complete states gracefully in engine and rendered UI", () => {
        const emptyPlan = buildNightwaveSessionPlan([], []);
        expect(emptyPlan.totalActs).toBe(0);
        expect(emptyPlan.totalRemainingStanding).toBe(0);
        expect(emptyPlan.tiersGained).toBe(0);
        expect(emptyPlan.rankedActs).toEqual([]);
        expect(emptyPlan.overlapCombos).toEqual([]);

        const emptyHtml = renderToStaticMarkup(
            createElement(NightwaveChallengeOptimizer, {
                challenges: [],
                doneIds: [],
                onToggleDone: () => undefined,
            }),
        );
        expect(emptyHtml).toContain("No active Nightwave acts right now");

        const single = [
            makeAct({
                id: "nw-done",
                title: "Polarized",
                desc: "Polarize a Weapon, Companion, or Warframe (not in Simulacrum).",
                reputation: 4_500,
            }),
        ];
        const allDonePlan = buildNightwaveSessionPlan(single, ["nw-done"], 2_000);
        expect(allDonePlan.remainingActsCount).toBe(0);
        expect(allDonePlan.totalRemainingStanding).toBe(0);
        expect(allDonePlan.tiersGained).toBe(0);
        expect(allDonePlan.completedActsCount).toBe(1);

        const allDoneHtml = renderToStaticMarkup(
            createElement(NightwaveChallengeOptimizer, {
                challenges: single,
                doneIds: ["nw-done"],
                onToggleDone: () => undefined,
                currentStanding: 2_000,
            }),
        );
        expect(allDoneHtml).toContain("All 1 active Nightwave acts completed");
        expect(allDoneHtml).toContain("Show completed (1)");
    });

    it("renders stackable combos, heuristic disclosure, and accessible completion toggles", () => {
        const challenges: NightwaveAct[] = [
            makeAct({
                id: "nw-cap",
                title: "Jailer",
                desc: "Complete 3 Capture missions.",
                reputation: 4_500,
            }),
            makeAct({
                id: "nw-relic",
                title: "Unlock Relics",
                desc: "Unlock 3 Relics",
                reputation: 4_500,
            }),
            makeAct({
                id: "nw-viral",
                title: "Go Viral",
                desc: "Kill 150 Enemies with <DT_VIRAL>Viral Damage.",
                isDaily: true,
                reputation: 1_000,
            }),
        ];

        const html = renderToStaticMarkup(
            createElement(NightwaveChallengeOptimizer, {
                challenges,
                doneIds: [],
                onToggleDone: () => undefined,
                currentStanding: 500,
            }),
        );
        expect(html).toContain("Stackable in 1 Run");
        expect(html).toContain("Void Fissure Capture");
        expect(html).toContain("planning heuristics");
        expect(html).toContain("Mark Jailer completed");
        expect(html).toContain("Tier +1 reached");
    });
});
