import { describe, expect, it } from "vitest";
import {
    buildSharedRequirementPlan,
    type RequirementAcquisitionOption,
    type RequirementItemDefinition,
    type RequirementRecipe,
    type SharedRequirementInput,
} from "../sharedRequirementEngine";

const route = (sourceId: string): RequirementAcquisitionOption => ({
    sourceId,
    label: sourceId,
    state: "available",
    availability: "permanent",
});

function item(itemId: string, options: Partial<RequirementItemDefinition> = {}): RequirementItemDefinition {
    return { itemId, name: itemId, acquisitions: [], ...options };
}

function recipe(
    id: string,
    outputItemId: string,
    options: Partial<RequirementRecipe> = {},
): RequirementRecipe {
    return {
        id,
        outputItemId,
        outputQuantity: 1,
        ingredients: [],
        blueprints: [],
        buildCredits: 0,
        buildTimeSeconds: 0,
        ...options,
    };
}

describe("shared global requirement allocation", () => {
    it("blocks internal records while respecting recorded ownership", () => {
        const plan = buildSharedRequirementPlan({
            goals: [{ id: "internal", itemId: "key", quantity: 2 }],
            items: { key: item("key", { isInternal: true, acquisitions: [route("invalid")] }) },
            recipesByOutput: {}, inventory: { counts: { key: 1 } },
        });
        expect(plan.goals[0]).toMatchObject({ owned: 1, remaining: 1, status: "internal" });
        expect(plan.acquisitionNeeds).toHaveLength(0);
    });

    it("allocates shared stock once across active goals", () => {
        const input: SharedRequirementInput = {
            goals: [
                { id: "goal-a", itemId: "ore", quantity: 3 },
                { id: "goal-b", itemId: "ore", quantity: 3 },
            ],
            items: { ore: item("ore", { acquisitions: [route("node:ore")] }) },
            recipesByOutput: {},
            inventory: { counts: { ore: 4 }, credits: 0 },
        };

        const plan = buildSharedRequirementPlan(input);
        expect(plan.goals.map((goal) => goal.owned)).toEqual([3, 1]);
        expect(plan.acquisitionNeeds).toEqual([
            expect.objectContaining({ itemId: "ore", quantity: 2, goalIds: ["goal-b"] }),
        ]);
        expect(plan.itemNeeds).toContainEqual(expect.objectContaining({
            itemId: "ore",
            totalDemand: 6,
            ownedAllocated: 4,
            remaining: 2,
            contributions: [
                { goalId: "goal-a", quantity: 3 },
                { goalId: "goal-b", quantity: 3 },
            ],
        }));
    });

    it("includes a known locked route only when prerequisite filters are ignored", () => {
        const lockedSource: RequirementAcquisitionOption = {
            sourceId: "node:locked",
            label: "Locked mission",
            state: "progression-locked",
            availability: "permanent",
            missingPrereqs: ["quest:required"],
        };
        const input: SharedRequirementInput = {
            goals: [{ id: "goal", itemId: "part", quantity: 1 }],
            items: { part: item("part", { acquisitions: [lockedSource] }) },
            recipesByOutput: {},
        };

        const defaultPlan = buildSharedRequirementPlan(input);
        expect(defaultPlan.acquisitionNeeds).toEqual([]);
        expect(defaultPlan.goals[0]?.status).toBe("progression-locked");

        const ignorePrerequisitesPlan = buildSharedRequirementPlan({
            ...input,
            accessibilityMode: "ignore-prerequisites",
        });
        expect(ignorePrerequisitesPlan.acquisitionNeeds).toEqual([
            expect.objectContaining({ itemId: "part", quantity: 1, sources: [lockedSource] }),
        ]);
        expect(ignorePrerequisitesPlan.goals[0]?.root.missingPrereqs).toEqual(["quest:required"]);
    });

    it("does not expand a fully owned output recipe", () => {
        const input: SharedRequirementInput = {
            goals: [{ id: "built", itemId: "weapon", quantity: 1 }],
            items: {
                weapon: item("weapon"),
                alloy: item("alloy", { acquisitions: [route("node:alloy")] }),
            },
            recipesByOutput: {
                weapon: [recipe("weapon-recipe", "weapon", { ingredients: [{ itemId: "alloy", count: 80 }] })],
            },
            inventory: { counts: { weapon: 1 }, credits: 0 },
        };

        const plan = buildSharedRequirementPlan(input);
        expect(plan.goals[0]?.status).toBe("complete");
        expect(plan.itemNeeds.map((need) => need.itemId)).toEqual(["weapon"]);
        expect(plan.acquisitionNeeds).toEqual([]);
    });

    it("uses an owned blueprint while keeping its missing ingredients outstanding", () => {
        const input: SharedRequirementInput = {
            goals: [{ id: "goal-frame", itemId: "frame", quantity: 1 }],
            items: {
                frame: item("frame"),
                frameBlueprint: item("frameBlueprint", { isBlueprint: true, acquisitions: [route("relic:frame-bp")] }),
                polymer: item("polymer", { acquisitions: [route("node:polymer")] }),
            },
            recipesByOutput: {
                frame: [recipe("frame-recipe", "frame", {
                    blueprints: [{ itemId: "frameBlueprint", count: 1, consumption: "reusable" }],
                    ingredients: [{ itemId: "polymer", count: 40 }],
                })],
            },
            inventory: { counts: { frameBlueprint: 1 }, credits: 0 },
        };

        const plan = buildSharedRequirementPlan(input);
        expect(plan.goals[0]?.root.status).toBe("missing-inputs");
        expect(plan.acquisitionNeeds).toEqual([
            expect.objectContaining({ itemId: "polymer", quantity: 40 }),
        ]);
        expect(plan.acquisitionNeeds.some((need) => need.itemId === "frameBlueprint")).toBe(false);
    });

    it("keeps direct acquisition as the default for optional recipes", () => {
        const input: SharedRequirementInput = {
            goals: [{ id: "goal-resource", itemId: "resource", quantity: 1 }],
            items: {
                resource: item("resource", { acquisitions: [route("node:resource")] }),
                rareAlloy: item("rareAlloy", { acquisitions: [route("node:alloy")] }),
            },
            recipesByOutput: {
                resource: [recipe("resource-recipe", "resource", { ingredients: [{ itemId: "rareAlloy", count: 900 }] })],
            },
            inventory: { counts: {}, credits: 0 },
        };

        const plan = buildSharedRequirementPlan(input);
        expect(plan.goals[0]?.root.action).toBe("acquire");
        expect(plan.acquisitionNeeds.map((need) => need.itemId)).toEqual(["resource"]);
    });

    it("allows an explicit craft choice when a direct route also exists", () => {
        const input: SharedRequirementInput = {
            goals: [{ id: "goal-resource", itemId: "resource", quantity: 1 }],
            items: {
                resource: item("resource", { acquisitions: [route("node:resource")] }),
                alloy: item("alloy", { acquisitions: [route("node:alloy")] }),
            },
            recipesByOutput: {
                resource: [recipe("resource-recipe", "resource", { ingredients: [{ itemId: "alloy", count: 3 }] })],
            },
            inventory: { counts: {}, credits: 0 },
            planPreferenceByItem: { resource: "craft" },
        };

        const plan = buildSharedRequirementPlan(input);
        expect(plan.goals[0]?.root.action).toBe("craft");
        expect(plan.acquisitionNeeds.map((need) => need.itemId)).toEqual(["alloy"]);
    });

    it("shares a known batch yield surplus with a later goal", () => {
        const input: SharedRequirementInput = {
            goals: [
                { id: "goal-a", itemId: "widget", quantity: 1 },
                { id: "goal-b", itemId: "widget", quantity: 1 },
            ],
            items: {
                widget: item("widget"),
                alloy: item("alloy", { acquisitions: [route("node:alloy")] }),
            },
            recipesByOutput: {
                widget: [recipe("widget-batch", "widget", { outputQuantity: 2, ingredients: [{ itemId: "alloy", count: 5 }] })],
            },
            inventory: { counts: {}, credits: 0 },
        };

        const plan = buildSharedRequirementPlan(input);
        expect(plan.goals.map((goal) => goal.root.action)).toEqual(["craft", "none"]);
        expect(plan.goals[1]?.root.planned).toBe(1);
        expect(plan.acquisitionNeeds).toEqual([
            expect.objectContaining({ itemId: "alloy", quantity: 5 }),
        ]);
    });

    it("reuses one known reusable blueprint across several craft actions", () => {
        const input: SharedRequirementInput = {
            goals: [
                { id: "goal-a", itemId: "frame", quantity: 1 },
                { id: "goal-b", itemId: "frame", quantity: 1 },
            ],
            items: {
                frame: item("frame"),
                blueprint: item("blueprint", { isBlueprint: true, acquisitions: [route("vendor:blueprint")] }),
            },
            recipesByOutput: {
                frame: [recipe("frame-recipe", "frame", { blueprints: [{ itemId: "blueprint", count: 1, consumption: "reusable" }] })],
            },
            inventory: { counts: { blueprint: 1 }, credits: 0 },
        };

        const plan = buildSharedRequirementPlan(input);
        expect(plan.acquisitionNeeds).toEqual([]);
        expect(plan.goals.map((goal) => goal.root.children[0]?.status)).toEqual(["complete", "complete"]);
    });

    it("shares a missing reusable blueprint acquisition across every dependent goal", () => {
        const plan = buildSharedRequirementPlan({
            goals: [
                { id: "goal-a", itemId: "frame-a", quantity: 1 },
                { id: "goal-b", itemId: "frame-b", quantity: 1 },
            ],
            items: {
                "frame-a": item("frame-a"),
                "frame-b": item("frame-b"),
                blueprint: item("blueprint", { isBlueprint: true, acquisitions: [route("vendor:blueprint")] }),
            },
            recipesByOutput: {
                "frame-a": [recipe("frame-a-recipe", "frame-a", { blueprints: [{ itemId: "blueprint", count: 1, consumption: "reusable" }] })],
                "frame-b": [recipe("frame-b-recipe", "frame-b", { blueprints: [{ itemId: "blueprint", count: 1, consumption: "reusable" }] })],
            },
            inventory: { counts: {}, credits: 0 },
        });

        expect(plan.acquisitionNeeds).toEqual([
            expect.objectContaining({ itemId: "blueprint", quantity: 1, goalIds: ["goal-a", "goal-b"] }),
        ]);
    });

    it("requires a new copy for each craft when the blueprint is consumed", () => {
        const input: SharedRequirementInput = {
            goals: [
                { id: "goal-a", itemId: "frame", quantity: 1 },
                { id: "goal-b", itemId: "frame", quantity: 1 },
            ],
            items: {
                frame: item("frame"),
                blueprint: item("blueprint", { isBlueprint: true, acquisitions: [route("relic:blueprint")] }),
            },
            recipesByOutput: {
                frame: [recipe("frame-recipe", "frame", { blueprints: [{ itemId: "blueprint", count: 1, consumption: "consumed" }] })],
            },
            inventory: { counts: { blueprint: 1 }, credits: 0 },
        };

        const plan = buildSharedRequirementPlan(input);
        expect(plan.acquisitionNeeds).toEqual([
            expect.objectContaining({ itemId: "blueprint", quantity: 1 }),
        ]);
    });

    it("allocates a weapon ingredient once even when another goal wants the same weapon", () => {
        const input: SharedRequirementInput = {
            goals: [
                { id: "build-composite", itemId: "composite", quantity: 1 },
                { id: "keep-weapon", itemId: "weapon", quantity: 1 },
            ],
            items: {
                composite: item("composite"),
                weapon: item("weapon", { acquisitions: [route("node:weapon")] }),
            },
            recipesByOutput: {
                composite: [recipe("composite-recipe", "composite", { ingredients: [{ itemId: "weapon", count: 1 }] })],
            },
            inventory: { counts: { weapon: 1 }, credits: 0 },
        };

        const plan = buildSharedRequirementPlan(input);
        expect(plan.acquisitionNeeds).toEqual([
            expect.objectContaining({ itemId: "weapon", quantity: 1, goalIds: ["keep-weapon"] }),
        ]);
    });

    it("keeps pending crafts separate from owned inventory and plans", () => {
        const input: SharedRequirementInput = {
            goals: [{ id: "goal-a", itemId: "widget", quantity: 2 }],
            items: { widget: item("widget", { acquisitions: [route("node:widget")] }) },
            recipesByOutput: {},
            inventory: { counts: { widget: 1 }, credits: 0 },
            pendingCrafts: [{ itemId: "widget", quantity: 1, jobId: "foundry-1" }],
        };

        const plan = buildSharedRequirementPlan(input);
        expect(plan.goals[0]).toMatchObject({ owned: 1, pending: 1, remaining: 1, status: "pending" });
        expect(plan.itemNeeds).toContainEqual(expect.objectContaining({ itemId: "widget", ownedAllocated: 1, pending: 1, remaining: 1 }));
        expect(plan.acquisitionNeeds).toEqual([]);
    });

    it("never marks a parent or batch surplus consumer craftable-now while a component is still pending", () => {
        const baseItems = {
            parent: item("parent"),
            comp: item("comp"),
            bolt: item("bolt", { acquisitions: [route("node:bolt")] }),
            ore: item("ore", { acquisitions: [route("node:ore")] }),
        };
        const baseRecipes = {
            parent: [recipe("parent-batch", "parent", {
                outputQuantity: 2,
                ingredients: [
                    { itemId: "comp", count: 1 },
                    { itemId: "bolt", count: 1 },
                ],
                buildCredits: 1000,
            })],
            comp: [recipe("comp-recipe", "comp", {
                ingredients: [{ itemId: "ore", count: 5 }],
                buildCredits: 500,
            })],
        };

        // 1. All non-pending inputs and credits owned, but comp is pending: parent and surplus consumer must be pending, never craftable-now.
        const awaitingPending = buildSharedRequirementPlan({
            goals: [
                { id: "goal-a", itemId: "parent", quantity: 1 },
                { id: "goal-b", itemId: "parent", quantity: 1 },
            ],
            items: baseItems,
            recipesByOutput: baseRecipes,
            inventory: { counts: { bolt: 1 }, credits: 1000 },
            pendingCrafts: [{ itemId: "comp", quantity: 1 }],
        });
        expect(awaitingPending.goals[0]?.status).toBe("pending");
        expect(awaitingPending.goals[1]?.status).toBe("pending");
        expect(awaitingPending.acquisitionNeeds).toEqual([]);

        // 2. Pending comp PLUS a missing farmable bolt: parent must report missing-inputs, not pending or craftable-now.
        const alsoMissing = buildSharedRequirementPlan({
            goals: [{ id: "goal-a", itemId: "parent", quantity: 1 }],
            items: baseItems,
            recipesByOutput: baseRecipes,
            inventory: { counts: {}, credits: 1000 },
            pendingCrafts: [{ itemId: "comp", quantity: 1 }],
        });
        expect(alsoMissing.goals[0]?.status).toBe("missing-inputs");
        expect(alsoMissing.acquisitionNeeds).toEqual([
            expect.objectContaining({ itemId: "bolt", quantity: 1 }),
        ]);

        // 3. Once comp is claimed to owned, parent becomes craftable-now.
        const claimed = buildSharedRequirementPlan({
            goals: [{ id: "goal-a", itemId: "parent", quantity: 1 }],
            items: baseItems,
            recipesByOutput: baseRecipes,
            inventory: { counts: { comp: 1, bolt: 1 }, credits: 1000 },
        });
        expect(claimed.goals[0]?.status).toBe("craftable-now");
    });

    it("marks a missing sparse inventory key as unrecorded rather than verified zero", () => {
        const plan = buildSharedRequirementPlan({
            goals: [{ id: "goal-a", itemId: "resource", quantity: 2 }],
            items: { resource: item("resource", { acquisitions: [route("node:resource")] }) },
            recipesByOutput: {},
            inventory: { counts: {}, credits: 0 },
        });

        expect(plan.goals[0]?.root).toMatchObject({ owned: 0, inventoryRecorded: false, remaining: 2 });
        expect(plan.itemNeeds[0]).toMatchObject({ inventoryRecorded: false, remaining: 2, remainingToPlan: 2 });
    });

    it("does not invent an acquisition when the source catalog has no evidence", () => {
        const plan = buildSharedRequirementPlan({
            goals: [{ id: "goal-a", itemId: "unresolved", quantity: 1 }],
            items: { unresolved: item("unresolved") },
            recipesByOutput: {},
            inventory: { counts: {} },
        });

        expect(plan.goals[0]?.status).toBe("acquisition-unknown");
        expect(plan.acquisitionNeeds).toEqual([]);
        expect(plan.itemNeeds[0]).toMatchObject({ itemId: "unresolved", inventoryRecorded: false, remainingToPlan: 1 });
    });

    it("chooses the feasible alternative with the least outstanding inputs", () => {
        const plan = buildSharedRequirementPlan({
            goals: [{ id: "goal-a", itemId: "widget", quantity: 1 }],
            items: {
                widget: item("widget"),
                common: item("common", { acquisitions: [route("node:common")] }),
                rare: item("rare", { acquisitions: [route("node:rare")] }),
            },
            recipesByOutput: {
                widget: [
                    recipe("a-rare-path", "widget", { ingredients: [{ itemId: "rare", count: 2 }] }),
                    recipe("b-common-path", "widget", { ingredients: [{ itemId: "common", count: 1 }] }),
                ],
            },
            inventory: { counts: { common: 1 }, credits: 0 },
        });

        expect(plan.goals[0]?.root.recipeId).toBe("b-common-path");
        expect(plan.acquisitionNeeds).toEqual([]);
    });

    it("reports cycles and bounds pathological workloads", () => {
        const cycle = buildSharedRequirementPlan({
            goals: [{ id: "goal-a", itemId: "a", quantity: 1 }],
            items: { a: item("a"), b: item("b") },
            recipesByOutput: {
                a: [recipe("a-b", "a", { ingredients: [{ itemId: "b", count: 1 }] })],
                b: [recipe("b-a", "b", { ingredients: [{ itemId: "a", count: 1 }] })],
            },
            inventory: { counts: {}, credits: 0 },
        });
        expect(cycle.goals[0]?.root.status).toBe("cycle");

        const bounded = buildSharedRequirementPlan({
            goals: [{ id: "goal-a", itemId: "a", quantity: 1 }],
            items: { a: item("a"), b: item("b") },
            recipesByOutput: {
                a: [recipe("a-b", "a", { ingredients: [{ itemId: "b", count: 1 }] })],
                b: [recipe("b-a", "b", { ingredients: [{ itemId: "a", count: 1 }] })],
            },
            inventory: { counts: {}, credits: 0 },
            maxWork: 1,
        });
        expect(bounded.truncated).toBe(true);
    });

    it("uses owned stock before reporting a cyclic branch", () => {
        const plan = buildSharedRequirementPlan({
            goals: [{ id: "goal-a", itemId: "a", quantity: 1 }],
            items: { a: item("a"), b: item("b") },
            recipesByOutput: {
                a: [recipe("a-b", "a", { ingredients: [{ itemId: "b", count: 1 }] })],
                b: [recipe("b-a", "b", { ingredients: [{ itemId: "a", count: 1 }] })],
            },
            inventory: { counts: { a: 1 }, credits: 0 },
        });

        expect(plan.goals[0]?.status).toBe("complete");
        expect(plan.acquisitionNeeds).toEqual([]);
    });

    it("keeps unknown Foundry affordability explicit", () => {
        const plan = buildSharedRequirementPlan({
            goals: [{ id: "goal-a", itemId: "widget", quantity: 1 }],
            items: {
                widget: item("widget"),
                alloy: item("alloy", { acquisitions: [route("node:alloy")] }),
            },
            recipesByOutput: {
                widget: [recipe("widget-recipe", "widget", { ingredients: [{ itemId: "alloy", count: 1 }], buildCredits: 100 })],
            },
            inventory: { counts: { alloy: 1 } },
        });

        expect(plan.goals[0]?.status).toBe("acquisition-unknown");
        expect(plan.goals[0]?.root.uncertainties).toContain("Credits inventory is not recorded; Foundry affordability is unknown.");
        expect(plan.currencyNeeds).toEqual([expect.objectContaining({ currencyId: "currency:credits", totalDemand: 100, inventoryRecorded: false })]);
    });
});

describe("shared allocation tiny exhaustive oracle", () => {
    it("matches the minimum exact outstanding source quantity for every recipe choice", () => {
        const recipes = [
            { id: "use-stock", ingredient: "x", count: 1 },
            { id: "use-alternative", ingredient: "y", count: 2 },
        ];
        const initialStock: Record<string, number> = { x: 1, y: 0 };
        const goals = [
            { id: "goal-widget", itemId: "widget", quantity: 1 },
            { id: "goal-x", itemId: "x", quantity: 1 },
        ];

        const oracle = recipes.map((choice) => {
            const remainingStock = { ...initialStock };
            const fromStock = Math.min(choice.count, remainingStock[choice.ingredient] ?? 0);
            remainingStock[choice.ingredient] = (remainingStock[choice.ingredient] ?? 0) - fromStock;
            const sourceContribution = new Map<string, number>();
            const recipeShortfall = choice.count - fromStock;
            if (recipeShortfall > 0) sourceContribution.set(choice.ingredient, recipeShortfall);
            const finalGoalShortfall = Math.max(0, goals[1]!.quantity - (remainingStock.x ?? 0));
            if (finalGoalShortfall > 0) sourceContribution.set("x", (sourceContribution.get("x") ?? 0) + finalGoalShortfall);
            return {
                recipeId: choice.id,
                sourceContribution,
                total: [...sourceContribution.values()].reduce((sum, value) => sum + value, 0),
            };
        });
        const expected = oracle.reduce((best, row) => row.total < best.total ? row : best);

        const plan = buildSharedRequirementPlan({
            goals,
            items: {
                widget: item("widget"),
                x: item("x", { acquisitions: [route("node:x")] }),
                y: item("y", { acquisitions: [route("node:y")] }),
            },
            recipesByOutput: {
                widget: recipes.map((candidate) => recipe(candidate.id, "widget", {
                    ingredients: [{ itemId: candidate.ingredient, count: candidate.count }],
                })),
            },
            inventory: { counts: initialStock, credits: 0 },
        });
        const engineSourceNeed = plan.acquisitionNeeds.reduce((sum, need) => sum + need.quantity, 0);
        expect(engineSourceNeed).toBe(expected.total);
        expect(plan.goals[0]?.root.recipeId).toBe(expected.recipeId);
        expect(plan.acquisitionNeeds).toEqual([
            expect.objectContaining({ itemId: "x", quantity: expected.sourceContribution.get("x"), sources: [expect.objectContaining({ sourceId: "node:x" })] }),
        ]);
    });
});
