import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { buildSharedRequirementPlan, type RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { PlannedTreeNode } from "./GoalsModal";

describe("goal tree allocation", () => {
    it("shows allocated stock and keeps crafted components separate from blueprints", () => {
        const ids = ["frame", "other", "component", "componentBlueprint", "ore"];
        const items = Object.fromEntries(ids.map((itemId) => [itemId, {
            itemId, name: itemId, acquisitions: [], isBlueprint: itemId === "componentBlueprint",
        }]));
        const recipe = (outputItemId: string, ingredients: RequirementRecipe["ingredients"],
            blueprints: RequirementRecipe["blueprints"] = []): RequirementRecipe => ({
            id: outputItemId, outputItemId, outputQuantity: 1, ingredients, blueprints,
            buildCredits: 0, buildTimeSeconds: 0,
        });
        const plan = buildSharedRequirementPlan({
            goals: [{ id: "frame", itemId: "frame", quantity: 1 }, { id: "other", itemId: "other", quantity: 1 }],
            items, inventory: { counts: { component: 1, componentBlueprint: 1, ore: 3 }, credits: 0 },
            recipesByOutput: {
                frame: [recipe("frame", [{ itemId: "component", count: 1 }, { itemId: "ore", count: 2 }])],
                component: [recipe("component", [], [{ itemId: "componentBlueprint", count: 1, consumption: "consumed" }])],
                other: [recipe("other", [{ itemId: "ore", count: 2 }])],
            },
        });
        const first = plan.goals[0].root;
        expect(first.children.find((child) => child.itemId === "component")).toMatchObject({ owned: 1, children: [] });
        expect(plan.goals[1].root.children[0]).toMatchObject({ itemId: "ore", owned: 1, remaining: 1 });
        const markup = renderToStaticMarkup(createElement(PlannedTreeNode, { node: first }));
        expect(markup).toContain("component");
        expect(markup).toContain("ore");
        expect(markup).toContain("Allocated");
        expect(markup).toContain("wf-tree-node-stat-value\">2</span>");
        expect(markup).not.toContain("componentBlueprint");
    });
});
