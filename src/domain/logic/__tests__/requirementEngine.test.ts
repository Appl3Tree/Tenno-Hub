import { describe, expect, it, vi } from "vitest";
import { buildFarmingSnapshot, buildRequirementsSnapshot, type RequirementsResult } from "../requirementEngine";
import { buildCatalogSharedRequirementPlan } from "../sharedRequirementCatalog";
import { buildSharedRequirementPlan } from "../sharedRequirementEngine";
import { SY } from "../../ids/syndicateIds";
import { useTrackerStore } from "../../../store/store";
import { makeDefaultState } from "../../../store/progressPack";

describe("shared Farming Planner integration", () => {
    it("keeps spoiler-protected goals out of farming deficits when prerequisite access is ignored", () => {
        const goal = {
            id: "tau-goal",
            type: "item",
            catalogId: "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon",
            qty: 1,
            isActive: true,
        };
        const base = {
            syndicates: [],
            goals: [goal],
            completedPrereqs: {},
            explicitCompletedPrereqs: {},
            inventory: { counts: {}, credits: 0, platinum: 0 },
            accessibilityMode: "ignore-prerequisites" as const,
        };

        const protectedRequirements = buildRequirementsSnapshot({ ...base, spoilerProtection: true });
        expect(protectedRequirements.sharedPlan?.goals).toEqual([]);
        expect(protectedRequirements.itemLines).toEqual([]);
        expect(protectedRequirements.currencyLines).toEqual([]);

        const revealedRequirements = buildRequirementsSnapshot({ ...base, spoilerProtection: false });
        expect(revealedRequirements.sharedPlan?.goals[0]?.root.name).toBe("Distilled Lashali");
    });

    it("retains syndicate rank-up farming requirements beside an empty goal plan", () => {
        const requirements = buildRequirementsSnapshot({
            syndicates: [{ id: SY.OSTRON, name: "Ostron", rank: 3 }],
            goals: [],
            completedPrereqs: {},
            inventory: { counts: {}, credits: 0, platinum: 0 },
            syndicateScope: "allRemaining",
        });

        expect(requirements.sharedPlan?.goals).toEqual([]);
        expect(requirements.itemLines.map((line) => line.name)).toContain("Maprico");

        const farming = buildFarmingSnapshot({ requirements, completedPrereqs: {} });
        const maprico = [...farming.targeted, ...farming.hidden].find((line) => line.name === "Maprico");
        expect(maprico).toMatchObject({ remaining: 10 });
    });

    it("sums blocked shared requirements for one exact item across goals", () => {
        const requirements = buildRequirementsSnapshot({
            syndicates: [],
            goals: [
                { id: "goal-a", type: "item", catalogId: "items:/Unknown/UnroutedResource", qty: 2, isActive: true },
                { id: "goal-b", type: "item", catalogId: "items:/Unknown/UnroutedResource", qty: 3, isActive: true },
            ],
            completedPrereqs: {},
            inventory: { counts: {}, credits: 0, platinum: 0 },
        });

        const farming = buildFarmingSnapshot({ requirements, completedPrereqs: {} });
        expect(farming.hidden).toContainEqual(expect.objectContaining({
            key: "items:/Unknown/UnroutedResource",
            remaining: 5,
            reason: "unknown-acquisition",
        }));
    });

    it("shows locked routes after accessible ones or only when prerequisite filtering is ignored", () => {
        const source = {
            sourceId: "data:node/ceres/bode",
            label: "Ceres - Bode",
            state: "progression-locked" as const,
            availability: "permanent" as const,
            missingPrereqs: ["junction_mars_ceres"],
        };
        const baseInput = {
            goals: [{ id: "goal", itemId: "items:/Lotus/Types/Recipes/TestPart", quantity: 1 }],
            items: {
                "items:/Lotus/Types/Recipes/TestPart": {
                    itemId: "items:/Lotus/Types/Recipes/TestPart",
                    name: "Test Part",
                    acquisitions: [source],
                },
            },
            recipesByOutput: {},
        };
        const defaultPlan = buildSharedRequirementPlan(baseInput);
        const ignoredPlan = buildSharedRequirementPlan({ ...baseInput, accessibilityMode: "ignore-prerequisites" });
        const requirements = (sharedPlan: typeof defaultPlan): RequirementsResult => ({
            itemLines: [],
            currencyLines: [],
            stats: { actionableItemCount: 0, overlapItemCount: 0, totalRemainingItems: 0, totalRemainingCredits: 0, totalRemainingPlatinum: 0 },
            sharedPlan,
        });

        const prioritized = buildFarmingSnapshot({
            requirements: requirements(defaultPlan),
            completedPrereqs: {},
            accessibilityMode: "prioritize-accessible",
        });
        expect(prioritized.targeted[0]?.sources).toContainEqual(expect.objectContaining({
            sourceId: source.sourceId,
            progressionLocked: true,
            missingPrereqs: source.missingPrereqs,
        }));
        expect(prioritized.hidden).toEqual([]);

        const accessibleOnly = buildFarmingSnapshot({
            requirements: requirements(defaultPlan),
            completedPrereqs: {},
            accessibilityMode: "accessible-only",
        });
        expect(accessibleOnly.targeted).toEqual([]);
        expect(accessibleOnly.hidden).toContainEqual(expect.objectContaining({ reason: "missing-prereqs" }));

        const ignored = buildFarmingSnapshot({
            requirements: requirements(ignoredPlan),
            completedPrereqs: {},
            accessibilityMode: "ignore-prerequisites",
            spoilerProtection: false,
        });
        expect(ignored.targeted[0]?.sources).toContainEqual(expect.objectContaining({ progressionLocked: true }));
    });

    it("propagates reordered goal priorities identically across buildCatalogSharedRequirementPlan and buildRequirementsSnapshot including after adding a third goal", () => {
        const storage = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => {
                storage.set(key, value);
            },
            removeItem: (key: string) => {
                storage.delete(key);
            },
        });

        const OROKIN_CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
        const LAVOS = "items:/Lotus/Powersuits/Alchemist/Alchemist"; // requires 3 Orokin Cells
        const LAVOS_PRIME = "items:/Lotus/Powersuits/Alchemist/LavosPrime"; // requires 5 Orokin Cells
        const NOVA = "items:/Lotus/Powersuits/AntiMatter/Anti"; // requires 1 Orokin Cell

        const before = structuredClone(useTrackerStore.getState().state);
        try {
            const seed = makeDefaultState();
            seed.inventory.counts = { [OROKIN_CELL]: 3 };
            expect(useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(seed)).ok).toBe(true);

            const store = useTrackerStore.getState();
            store.addGoalCatalog(LAVOS, 1, "item");
            store.addGoalCatalog(LAVOS_PRIME, 1, "item");

            const initialGoals = useTrackerStore.getState().state.goals;
            const lavosGoalId = initialGoals[0]!.id;
            const lavosPrimeGoalId = initialGoals[1]!.id;

            // Reorder Lavos Prime ahead of Lavos so Lavos Prime receives the 3 owned Orokin Cells first
            store.reorderGoalPriority(lavosPrimeGoalId, lavosGoalId);
            const reorderedGoals = useTrackerStore.getState().state.goals;
            expect(reorderedGoals.map((g) => g.id)).toEqual([lavosPrimeGoalId, lavosGoalId]);
            expect(reorderedGoals.map((g) => g.priority)).toEqual([2, 1]);

            // Even when passed in reversed array order, explicit priority keeps allocationOrder identical
            const reversedTwo = [...reorderedGoals].reverse();
            const catalogPlanTwo = buildCatalogSharedRequirementPlan({
                goals: reversedTwo,
                inventory: { counts: { [OROKIN_CELL]: 3 }, credits: 0 },
                completedPrereqs: {},
                spoilerProtection: false,
            });
            const reqSnapshotTwo = buildRequirementsSnapshot({
                syndicates: [],
                goals: reversedTwo,
                completedPrereqs: {},
                inventory: { counts: { [OROKIN_CELL]: 3 }, credits: 0 },
                spoilerProtection: false,
            });

            expect(catalogPlanTwo.allocationOrder).toEqual([lavosPrimeGoalId, lavosGoalId]);
            expect(reqSnapshotTwo.sharedPlan?.allocationOrder).toEqual(catalogPlanTwo.allocationOrder);

            const primeCellAlloc = reqSnapshotTwo.sharedPlan?.allocationTrace.find(
                (row) => row.goalId === lavosPrimeGoalId && row.itemId === OROKIN_CELL,
            );
            const lavosCellAlloc = reqSnapshotTwo.sharedPlan?.allocationTrace.find(
                (row) => row.goalId === lavosGoalId && row.itemId === OROKIN_CELL,
            );
            expect(primeCellAlloc?.owned).toBe(3);
            expect(lavosCellAlloc?.owned).toBe(0);

            // Adding a third goal normalizes sequential priorities 3..1 without diverging from array order
            store.addGoalCatalog(NOVA, 1, "item");
            const threeGoals = useTrackerStore.getState().state.goals;
            const novaGoalId = threeGoals[2]!.id;
            expect(threeGoals.map((g) => g.id)).toEqual([lavosPrimeGoalId, lavosGoalId, novaGoalId]);
            expect(threeGoals.map((g) => g.priority)).toEqual([3, 2, 1]);

            const reversedThree = [...threeGoals].reverse();
            const catalogPlanThree = buildCatalogSharedRequirementPlan({
                goals: reversedThree,
                inventory: { counts: { [OROKIN_CELL]: 3 }, credits: 0 },
                completedPrereqs: {},
                spoilerProtection: false,
            });
            const reqSnapshotThree = buildRequirementsSnapshot({
                syndicates: [],
                goals: reversedThree,
                completedPrereqs: {},
                inventory: { counts: { [OROKIN_CELL]: 3 }, credits: 0 },
                spoilerProtection: false,
            });

            expect(catalogPlanThree.allocationOrder).toEqual([lavosPrimeGoalId, lavosGoalId, novaGoalId]);
            expect(reqSnapshotThree.sharedPlan?.allocationOrder).toEqual(catalogPlanThree.allocationOrder);
        } finally {
            useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(before));
            vi.unstubAllGlobals();
        }
    });

    it("does not collide cached snapshots when distinct explicit false prerequisites have equal key counts", () => {
        const goals = [
            {
                id: "goal-lavos-cache-test",
                type: "item" as const,
                catalogId: "items:/Lotus/Powersuits/Alchemist/Alchemist",
                qty: 1,
                isActive: true,
            },
        ];

        const snapLockedHeart = buildRequirementsSnapshot({
            syndicates: [],
            goals,
            completedPrereqs: {},
            explicitCompletedPrereqs: { quest_heart_of_deimos: false },
            inventory: { counts: {}, credits: 0 },
            spoilerProtection: false,
        });

        const snapOtherFalse = buildRequirementsSnapshot({
            syndicates: [],
            goals,
            completedPrereqs: {},
            explicitCompletedPrereqs: { quest_vors_prize: false },
            inventory: { counts: {}, credits: 0 },
            spoilerProtection: false,
        });

        expect(snapOtherFalse).not.toBe(snapLockedHeart);
    });

    it("allocates pending Foundry outputs once across goals, updates demand/craftability on claim, and lists off-goal queue without active goals", () => {
        const RHINO_PRIME = "items:/Lotus/Powersuits/Rhino/RhinoPrime";
        const RHINO_BP = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeBlueprint";
        const RHINO_NEURO = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetComponent";
        const RHINO_NEURO_BP = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetBlueprint";
        const RHINO_CHASSIS = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisComponent";
        const RHINO_SYSTEMS = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeSystemsComponent";
        const OROKIN_CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
        const RUBEDO = "items:/Lotus/Types/Items/MiscItems/Rubedo";
        const FORMA = "items:/Lotus/Types/Items/MiscItems/Forma";
        const TAU_RESOURCE = "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon";

        // 1. Two goals both want Rhino Prime Neuroptics while only 1 is pending in Foundry (plus off-goal Forma).
        const baseCounts = {
            [RHINO_BP]: 1,
            [RHINO_CHASSIS]: 1,
            [RHINO_SYSTEMS]: 1,
            [OROKIN_CELL]: 3,
        };
        const pendingInventory = {
            counts: baseCounts,
            foundryCounts: { [RHINO_NEURO]: 1, [FORMA]: 2 },
            credits: 100_000,
            platinum: 0,
        };
        const goals = [
            { id: "goal-rhino", type: "item", catalogId: RHINO_PRIME, qty: 1, isActive: true, priority: 2 },
            { id: "goal-neuro", type: "item", catalogId: RHINO_NEURO, qty: 1, isActive: true, priority: 1 },
        ];

        const pendingReqs = buildRequirementsSnapshot({
            syndicates: [],
            goals,
            completedPrereqs: {},
            inventory: pendingInventory,
            spoilerProtection: false,
        });
        const pendingFarming = buildFarmingSnapshot({
            requirements: pendingReqs,
            completedPrereqs: {},
            spoilerProtection: false,
        });

        // Rhino Prime's Neuroptics is pending (not owned), so Rhino Prime must NOT be Craftable Now or owned.
        expect(pendingReqs.sharedPlan?.goals[0]).toMatchObject({ itemId: RHINO_PRIME, owned: 0, status: "pending" });
        expect(pendingFarming.craftableNow).toEqual([]);
        // Only the second goal expands Neuroptics recipe (750 Rubedo for 1 copy, never 1,500 for 2; 1 Neuroptics BP).
        const rubedoTarget = [...pendingFarming.targeted, ...pendingFarming.hidden].find((line) => line.key === RUBEDO);
        expect(rubedoTarget?.remaining).toBe(750);
        const neuroBpLine = pendingReqs.itemLines.find((line) => line.key === RHINO_NEURO_BP);
        expect(neuroBpLine).toMatchObject({ totalNeed: 1, remainingToPlan: 1 });
        // Foundry In Progress shows one row per canonical item including off-goal Forma, not per-goal allocations.
        expect(pendingFarming.pending).toEqual([
            { key: FORMA, name: "Forma", quantity: 2 },
            { key: RHINO_NEURO, name: "Rhino Prime Neuroptics", quantity: 1 },
        ]);

        // 2. Claiming Rhino Prime Neuroptics moves it to owned without mutating credits/ingredients and unlocks Craftable Now for Rhino Prime.
        const claimedReqs = buildRequirementsSnapshot({
            syndicates: [],
            goals,
            completedPrereqs: {},
            inventory: {
                counts: { ...baseCounts, [RHINO_NEURO]: 1 },
                foundryCounts: { [FORMA]: 2 },
                credits: 100_000,
                platinum: 0,
            },
            spoilerProtection: false,
        });
        const claimedFarming = buildFarmingSnapshot({
            requirements: claimedReqs,
            completedPrereqs: {},
            spoilerProtection: false,
        });
        expect(claimedFarming.craftableNow).toContainEqual(expect.objectContaining({ key: RHINO_PRIME, quantity: 1, goalId: "goal-rhino" }));
        expect(claimedFarming.pending).toEqual([{ key: FORMA, name: "Forma", quantity: 2 }]);

        // 3. Zero active goals still surfaces the tracked Foundry queue while applying spoiler policy.
        const emptyGoalProtectedReqs = buildRequirementsSnapshot({
            syndicates: [],
            goals: [],
            completedPrereqs: {},
            explicitCompletedPrereqs: {},
            inventory: { counts: {}, foundryCounts: { [FORMA]: 2, [TAU_RESOURCE]: 1 }, credits: 0, platinum: 0 },
            spoilerProtection: true,
        });
        const emptyGoalProtectedFarming = buildFarmingSnapshot({
            requirements: emptyGoalProtectedReqs,
            completedPrereqs: {},
            explicitCompletedPrereqs: {},
            spoilerProtection: true,
        });
        expect(emptyGoalProtectedFarming.pending).toEqual([{ key: FORMA, name: "Forma", quantity: 2 }]);

        const emptyGoalRevealedReqs = buildRequirementsSnapshot({
            syndicates: [],
            goals: [],
            completedPrereqs: {},
            explicitCompletedPrereqs: {},
            inventory: { counts: {}, foundryCounts: { [FORMA]: 2, [TAU_RESOURCE]: 1 }, credits: 0, platinum: 0 },
            spoilerProtection: false,
        });
        const emptyGoalRevealedFarming = buildFarmingSnapshot({
            requirements: emptyGoalRevealedReqs,
            completedPrereqs: {},
            explicitCompletedPrereqs: {},
            spoilerProtection: false,
        });
        expect(emptyGoalRevealedFarming.pending).toEqual([
            { key: TAU_RESOURCE, name: "Distilled Lashali", quantity: 1 },
            { key: FORMA, name: "Forma", quantity: 2 },
        ]);

        // 4. Syndicate sacrifice uses unallocated pending without double-allocating pending already used by personal goals.
        // Steel Meridian rank 1 -> rank 2 requires 1 Forma.
        const syndicateCovered = buildRequirementsSnapshot({
            syndicates: [{ id: SY.STEEL_MERIDIAN, name: "Steel Meridian", rank: 1 }],
            goals: [],
            completedPrereqs: {},
            inventory: { counts: {}, foundryCounts: { [FORMA]: 1 }, credits: 0, platinum: 0 },
            syndicateScope: "nextOnly",
            spoilerProtection: false,
        });
        const formaSacrificeLine = syndicateCovered.itemLines.find((line) => line.key === FORMA);
        expect(formaSacrificeLine).toMatchObject({ have: 0, remaining: 1, pending: 1, remainingToPlan: 0 });
        const syndicateCoveredFarming = buildFarmingSnapshot({
            requirements: syndicateCovered,
            completedPrereqs: {},
            spoilerProtection: false,
        });
        expect([...syndicateCoveredFarming.targeted, ...syndicateCoveredFarming.hidden].some((line) => line.key === FORMA)).toBe(false);

        const sharedWithPersonal = buildRequirementsSnapshot({
            syndicates: [{ id: SY.STEEL_MERIDIAN, name: "Steel Meridian", rank: 1 }],
            goals: [{ id: "personal-forma", type: "item", catalogId: FORMA, qty: 1, isActive: true }],
            completedPrereqs: {},
            inventory: { counts: {}, foundryCounts: { [FORMA]: 1 }, credits: 0, platinum: 0 },
            syndicateScope: "nextOnly",
            spoilerProtection: false,
        });
        expect(sharedWithPersonal.itemLines.find((line) => line.key === FORMA)).toMatchObject({
            totalNeed: 2,
            have: 0,
            remaining: 2,
            pending: 1,
            remainingToPlan: 1,
        });
    });
});
