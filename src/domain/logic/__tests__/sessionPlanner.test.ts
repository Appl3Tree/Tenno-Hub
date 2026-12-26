import { describe, expect, it } from "vitest";
import { buildExplainableSessionPlan, type SessionPlannerInput } from "../sessionPlanner";

function makeBaseInput(overrides: Partial<SessionPlannerInput> = {}): SessionPlannerInput {
    return {
        budgetMinutes: 30,
        worldStateAvailable: true,
        opportunities: [
            {
                id: "fissure-lith-capture",
                category: "fissure",
                title: "Lith Capture · Hepit (Void)",
                subtitle: "Cracks Lith W4 for Wisp Prime Blueprint",
                matchReasons: ["Matches Wisp Prime Blueprint", "3 owned relics"],
                accessState: "ready",
                score: 35,
                targetPage: "relic_planner",
            },
            {
                id: "fissure-tau-locked",
                category: "fissure",
                title: "Omnia Survival · Fornax",
                subtitle: "Spoiler-locked node",
                matchReasons: ["Matches Prime goal"],
                accessState: "locked",
                lockReason: "Requires Tau quest",
                score: 99,
                targetPage: "relic_planner",
            },
        ],
        actionableUnlocks: [
            {
                prereqId: "the_second_dream",
                title: "The Second Dream",
                description: "Unlocks Focus & Lua",
                category: "Quests",
                blocked: false,
                tags: ["Main Story"],
            } as never,
            {
                prereqId: "the_new_war",
                title: "The New War",
                description: "Blocked quest",
                category: "Quests",
                blocked: true,
                tags: ["Main Story"],
            } as never,
        ],
        activeGoals: [
            {
                id: "goal-wisp-prime",
                catalogId: "items:/Lotus/Powersuits/Wisp/WispPrime",
                name: "Wisp Prime",
                targetQty: 1,
                ownedQty: 0,
                remainingQty: 1,
            },
        ],
        featuredMastery: [
            {
                catalogId: "items:/Lotus/Weapons/Tenno/Rifle/BratonPrime",
                name: "Braton Prime",
                category: "Primary",
                xp: 3000,
                statusLabel: "Craft Ready",
                detailText: "All components owned",
                isPreview: false,
            },
            {
                catalogId: "items:/Lotus/Weapons/Tenno/Pistol/LexPrime",
                name: "Lex Prime",
                category: "Secondary",
                xp: 3000,
                statusLabel: "Level Up",
                detailText: "Owned rank 0",
                isPreview: false,
            },
        ],
        allowances: [
            {
                key: "DailyAffiliationCetus",
                label: "Ostron",
                remaining: 18500,
                cap: 24500,
                earned: 6000,
                fraction: 6000 / 24500,
                resetsAt: "2026-12-22T00:00:00.000Z",
                stale: false,
                importedAt: "2026-12-21T12:00:00.000Z",
            },
        ],
        dailyTasksRemaining: 2,
        weeklyTasksRemaining: 3,
        dailyCountdown: "4h 12m",
        weeklyCountdown: "2d 8h",
        ...overrides,
    };
}

describe("buildExplainableSessionPlan", () => {
    it("excludes locked opportunities and blocked prerequisites while packing accessible steps into 15/30/60m windows", () => {
        const plan15 = buildExplainableSessionPlan(makeBaseInput({ budgetMinutes: 15 }));
        const plan30 = buildExplainableSessionPlan(makeBaseInput({ budgetMinutes: 30 }));
        const plan60 = buildExplainableSessionPlan(makeBaseInput({ budgetMinutes: 60 }));

        for (const plan of [plan15, plan30, plan60]) {
            const allIds = [...plan.selectedSteps, ...plan.overflowSteps].map((s) => s.id);
            expect(allIds).not.toContain("opp:fissure-tau-locked");
            expect(allIds).not.toContain("unlock:the_new_war");
            for (const step of plan.selectedSteps) {
                expect(step.whyNow.length).toBeGreaterThan(10);
                expect(step.assumptionNote).toMatch(/Estimated ~\d+m/);
            }
        }

        expect(plan15.totalEstimatedMinutes).toBeLessThanOrEqual(15);
        expect(plan30.totalEstimatedMinutes).toBeLessThanOrEqual(30);
        expect(plan60.totalEstimatedMinutes).toBeLessThanOrEqual(60);
        expect(plan60.selectedSteps.length).toBeGreaterThan(plan15.selectedSteps.length);
    });

    it("degrades cleanly with an explicit offline notice when World State is unavailable", () => {
        const offline = buildExplainableSessionPlan(
            makeBaseInput({
                budgetMinutes: 30,
                worldStateAvailable: false,
            }),
        );

        expect(offline.worldStateAvailable).toBe(false);
        expect(offline.statusNotice).toContain("Live World State feed unavailable");
        expect(offline.selectedSteps.every((s) => s.category !== "expiring_live")).toBe(true);
        expect(offline.selectedSteps.length).toBeGreaterThan(0);
    });

    it("excludes Kuva, Tenet, and Coda Adversary weapons from immediate goal-farming recommendations", () => {
        const adversaryOnly = buildExplainableSessionPlan(
            makeBaseInput({
                budgetMinutes: 60,
                activeGoals: [
                    {
                        id: "goal-kuva-hek",
                        catalogId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hek/KuvaHekWeapon",
                        name: "Kuva Hek",
                        targetQty: 1,
                        ownedQty: 0,
                        remainingQty: 1,
                    },
                    {
                        id: "goal-tenet-arca-plasmor",
                        catalogId: "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEArcaPlasmor/CrpBEArcaPlasmor",
                        name: "Tenet Arca Plasmor",
                        targetQty: 1,
                        ownedQty: 0,
                        remainingQty: 1,
                    },
                    {
                        id: "goal-coda-sporothrix",
                        catalogId: "items:/Lotus/Weapons/Infested/InfestedLich/LongGuns/CodaSporothrix",
                        name: "Coda Sporothrix",
                        targetQty: 1,
                        ownedQty: 0,
                        remainingQty: 1,
                    },
                    {
                        id: "goal-tenet-ferrox",
                        catalogId: "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEFerrox/CrpBEFerrox",
                        name: "Tenet Ferrox",
                        targetQty: 1,
                        ownedQty: 0,
                        remainingQty: 1,
                    },
                ],
            }),
        );
        const adversaryAllSteps = [...adversaryOnly.selectedSteps, ...adversaryOnly.overflowSteps];
        expect(adversaryAllSteps.some((s) => s.category === "goal_farm")).toBe(false);

        const mixed = buildExplainableSessionPlan(
            makeBaseInput({
                budgetMinutes: 60,
                activeGoals: [
                    {
                        id: "goal-kuva-hek",
                        catalogId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hek/KuvaHekWeapon",
                        name: "Kuva Hek",
                        targetQty: 1,
                        ownedQty: 0,
                        remainingQty: 1,
                    },
                    {
                        id: "goal-wisp-prime",
                        catalogId: "items:/Lotus/Powersuits/Wisp/WispPrime",
                        name: "Wisp Prime",
                        targetQty: 1,
                        ownedQty: 0,
                        remainingQty: 1,
                    },
                ],
            }),
        );
        const mixedFarmStep = [...mixed.selectedSteps, ...mixed.overflowSteps].find((s) => s.category === "goal_farm");
        expect(mixedFarmStep).toBeDefined();
        expect(mixedFarmStep?.id).toBe("goal:goal-wisp-prime");
        expect(mixedFarmStep?.title).toBe("Farm goal materials: Wisp Prime");
        expect(mixedFarmStep?.subtitle).toBe("1 remaining");
    });

    it("excludes directly pinned Live Heartcell and other Adversary-hunt-only goals from Today's Plan", () => {
        const heartcellOnly = buildExplainableSessionPlan(
            makeBaseInput({
                budgetMinutes: 60,
                activeGoals: [
                    {
                        id: "goal-live-heartcell",
                        catalogId: "items:/Lotus/Types/Items/MiscItems/CodaWeaponBucks",
                        name: "Live Heartcell",
                        targetQty: 10,
                        ownedQty: 0,
                        remainingQty: 10,
                    },
                ],
            }),
        );
        const allSteps = [...heartcellOnly.selectedSteps, ...heartcellOnly.overflowSteps];
        expect(allSteps.some((s) => s.category === "goal_farm")).toBe(false);

        const mixedWithHeartcell = buildExplainableSessionPlan(
            makeBaseInput({
                budgetMinutes: 60,
                activeGoals: [
                    {
                        id: "goal-live-heartcell",
                        catalogId: "items:/Lotus/Types/Items/MiscItems/CodaWeaponBucks",
                        name: "Live Heartcell",
                        targetQty: 10,
                        ownedQty: 0,
                        remainingQty: 10,
                    },
                    {
                        id: "goal-wisp-prime",
                        catalogId: "items:/Lotus/Powersuits/Wisp/WispPrime",
                        name: "Wisp Prime",
                        targetQty: 1,
                        ownedQty: 0,
                        remainingQty: 1,
                    },
                ],
            }),
        );
        const farmStep = [...mixedWithHeartcell.selectedSteps, ...mixedWithHeartcell.overflowSteps]
            .find((s) => s.category === "goal_farm");
        expect(farmStep?.id).toBe("goal:goal-wisp-prime");
        expect(farmStep?.subtitle).toBe("1 remaining");
    });
});
