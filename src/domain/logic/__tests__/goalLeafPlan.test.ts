import { createElement } from "react";
import type * as ReactModule from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadHtml } from "../../../test/htmlQuery";
import { describe, expect, it, vi } from "vitest";
import { useTrackerStore } from "../../../store/store";
import Goals from "../../../pages/Goals";
import Requirements from "../../../pages/Requirements";
import Relics from "../../../pages/Relics";
import type { GoalsTab } from "../../../pages/goals/goalsUtils";
import type { UserGoalV1 } from "../../models/userState";
import { SY } from "../../ids/syndicateIds";
import { buildGoalLeafPlan, includeSyndicateSacrifices, isGoalActive, normalizeSharedCatalogGoals } from "../goalLeafPlan";
import { buildRequirementsSnapshot } from "../requirementEngine";
import { buildCatalogSharedRequirementPlan, getWfcdRequirementRecipes, type SharedCatalogPlanArgs } from "../sharedRequirementCatalog";
import { buildSharedRequirementPlan } from "../sharedRequirementEngine";

// Render the real panels from the same tracker snapshot without a browser dependency.
const view = vi.hoisted(() => ({ tab: "personal" as GoalsTab }));
vi.mock("react", async (importOriginal) => {
    const react = await importOriginal<typeof ReactModule>();
    function useState<T>(initial: T | (() => T)) {
        return react.useState(initial === "personal" ? view.tab as T : initial);
    }
    return { ...react, useState };
});

const CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const LAVOS = "items:/Lotus/Powersuits/Alchemist/Alchemist";
const LAVOS_PRIME = "items:/Lotus/Powersuits/Alchemist/LavosPrime";
const FORMA = "items:/Lotus/Types/Items/MiscItems/Forma";
const FORMA_STORE_ALIAS = "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma";
const CIPHER = "items:/Lotus/Types/Restoratives/Cipher";
const CIPHER_BLUEPRINT = "items:/Lotus/Types/StoreItems/Consumables/CipherBlueprint";
const RHINO_PRIME_BP = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeBlueprint";
const RHINO_PRIME_HELMET_BP = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetBlueprint";
const HIDDEN_TAU_RESOURCE = "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon";
const STEEL_MERIDIAN = { id: SY.STEEL_MERIDIAN, name: "Steel Meridian", rank: 0 };
const CAN_SHOW_ALL = () => true;

type StoredGoalInput = Pick<UserGoalV1, "id" | "catalogId" | "qty" | "type"> & { isActive?: boolean };

function goal(id: string, catalogId: string, qty: number, isActive?: boolean): StoredGoalInput {
    return { id, catalogId, qty, isActive, type: "item" };
}

function nextSacrifices(syndicate: { id: string; name: string; rank: number }) {
    return buildRequirementsSnapshot({ syndicates: [syndicate], goals: [], inventory: {}, completedPrereqs: {} }).itemLines;
}

function leafPlan(args: SharedCatalogPlanArgs, syndicateLabelsByGoalId = new Map<string, string>()) {
    const plan = buildCatalogSharedRequirementPlan(args);
    return buildGoalLeafPlan({ plan, inventory: args.inventory, syndicateLabelsByGoalId, canShowItem: CAN_SHOW_ALL });
}

function headerStats(markup: string, labels: string[]): string[] {
    const $ = loadHtml(markup);
    const hero = $("h1").first().closest("section");
    return labels.map((label) => hero.find("div").filter((_, node) => $(node).text() === label).next().text());
}

function storedGoal(entry: StoredGoalInput): UserGoalV1 {
    // Historical saves permit an absent active flag even though current saves write a boolean.
    return { ...entry, createdAtIso: "2025-01-01T00:00:00.000Z", updatedAtIso: "2025-01-01T00:00:00.000Z" } as UserGoalV1;
}

describe("Combined Foundry leaf plan", () => {
    it("subtracts one Orokin Cell stock from both frames' recipe demand", () => {
        const goals = normalizeSharedCatalogGoals([goal("frame-a", LAVOS, 1, true), goal("frame-b", LAVOS_PRIME, 1, true)], {}, false);
        const { lines } = leafPlan({ goals, inventory: { counts: { [CELL]: 3 } }, completedPrereqs: {}, spoilerProtection: false });

        expect(lines.filter((line) => line.catalogId === CELL)).toEqual([{
            catalogId: CELL, name: "Orokin Cell", totalNeed: 8, have: 3, remaining: 5,
            personalLeafNeed: 8, syndicateNeed: 0, usedBy: ["Lavos", "Lavos Prime"],
        }]);
        expect(lines.map((line) => line.catalogId)).not.toContain(LAVOS);
        expect(lines.map((line) => line.catalogId)).not.toContain(LAVOS_PRIME);
    });

    it("reserves a sacrifice even when it would be covered without the personal target", () => {
        const sacrificeLines = nextSacrifices(STEEL_MERIDIAN);
        const morphics = sacrificeLines.find((line) => line.name === "Morphics")!.key;
        const personalGoals = normalizeSharedCatalogGoals([goal("own-morphics", morphics, 1, true)], {}, false);
        const { goals, syndicateLabelsByGoalId } = includeSyndicateSacrifices(personalGoals, sacrificeLines);
        const { lines, totalRemaining } = leafPlan({
            goals, inventory: { counts: { [morphics]: 2 } }, completedPrereqs: {}, spoilerProtection: false,
        }, syndicateLabelsByGoalId);

        expect(lines).toEqual([{
            catalogId: morphics, name: "Morphics", totalNeed: 3, have: 2, remaining: 1,
            personalLeafNeed: 1, syndicateNeed: 2, usedBy: ["Morphics", "Steel Meridian → Rank 1"],
        }]);
        expect(totalRemaining).toBe(1);
    });

    it("expands a crafted sacrifice instead of listing both the output and its raw ingredients", () => {
        const sacrificeLines = nextSacrifices({ id: SY.OSTRON, name: "Ostron", rank: 3 });
        const alloy = sacrificeLines.find((line) => line.name === "Fersteel Alloy")!.key;
        const { goals, syndicateLabelsByGoalId } = includeSyndicateSacrifices([], sacrificeLines);
        const { lines } = leafPlan({
            goals, inventory: {}, completedPrereqs: {}, spoilerProtection: false, planPreferenceByItem: { [alloy]: "craft" },
        }, syndicateLabelsByGoalId);

        expect(lines.map((line) => line.catalogId)).not.toContain(alloy);
        expect(lines).toContainEqual(expect.objectContaining({
            name: "Ferros", personalLeafNeed: 0, usedBy: ["Ostron → Rank 4"],
        }));
    });

    it("merges alias leaf IDs without double-counting alias stock records", () => {
        const inventory = { counts: { [FORMA]: 1, [FORMA_STORE_ALIAS]: 1 } };
        const plan = buildSharedRequirementPlan({
            goals: [
                { id: "own-forma", itemId: FORMA, quantity: 1 },
                { id: "sacrifice", itemId: FORMA_STORE_ALIAS, quantity: 1 },
            ],
            items: { [FORMA]: { itemId: FORMA, name: "Forma", acquisitions: [] } },
            recipesByOutput: {},
            inventory,
        });
        const { lines } = buildGoalLeafPlan({
            plan, inventory, syndicateLabelsByGoalId: new Map([["sacrifice", "Steel Meridian → Rank 2"]]), canShowItem: CAN_SHOW_ALL,
        });

        expect(lines).toEqual([{
            catalogId: FORMA, name: "Forma", totalNeed: 2, have: 1, remaining: 1,
            personalLeafNeed: 1, syndicateNeed: 1, usedBy: ["Forma", "Steel Meridian → Rank 2"],
        }]);
    });

    it("charges one reusable blueprint across multiple craft actions", () => {
        const recipe = getWfcdRequirementRecipes()[CIPHER]!.find((candidate) =>
            candidate.blueprints.some((blueprint) => blueprint.itemId === CIPHER_BLUEPRINT))!;
        const goals = normalizeSharedCatalogGoals([goal("cipher-a", CIPHER, 1, true), goal("cipher-b", CIPHER, 1, true)], {}, false);
        const { lines } = leafPlan({
            goals, inventory: {}, completedPrereqs: {}, spoilerProtection: false, planPreferenceByItem: { [CIPHER]: "craft" },
            preferredRecipeIdByItem: { [CIPHER]: recipe.id },
        });

        expect(lines.find((line) => line.catalogId === CIPHER_BLUEPRINT)).toMatchObject({
            totalNeed: 1, remaining: 1, usedBy: ["Cipher"],
        });
        expect(lines.find((line) => line.name === "Ferrite")).toMatchObject({ totalNeed: 800, remaining: 800 });
    });

    it("does not treat transaction inputs as ingredients of a directly acquired leaf", () => {
        const plan = buildSharedRequirementPlan({
            goals: [{ id: "refine", itemId: "radiant-relic", quantity: 1 }], inventory: {}, recipesByOutput: {},
            items: {
                "radiant-relic": {
                    itemId: "radiant-relic", name: "Radiant relic", acquisitions: [{
                        sourceId: "data:relic-refinement", label: "Refinement", state: "available", availability: "permanent",
                        inputOptions: [{ outputQuantity: 1, inputs: [{ itemId: "void-traces", count: 100 }] }],
                    }],
                },
            },
        });
        const { lines } = buildGoalLeafPlan({ plan, inventory: {}, syndicateLabelsByGoalId: new Map(), canShowItem: CAN_SHOW_ALL });
        expect(lines.map(({ catalogId, remaining }) => [catalogId, remaining])).toEqual([["radiant-relic", 1]]);
    });
});

describe("planner goal selection and summary", () => {
    it("normalizes legacy targets and keeps the Goals header unchanged across all three tabs", () => {
        const morphics = nextSacrifices(STEEL_MERIDIAN).find((line) => line.name === "Morphics")!.key;
        const goals = [
            goal("legacy", RHINO_PRIME_BP, 1),
            goal("current", morphics, 1, true),
            goal("paused", RHINO_PRIME_HELMET_BP, 1, false),
            goal("hidden", HIDDEN_TAU_RESOURCE, 1, true),
        ];
        expect(normalizeSharedCatalogGoals(goals, {}, true).filter(isGoalActive).map(({ id }) => id)).toEqual(["legacy", "current"]);

        const { state } = useTrackerStore.getInitialState();
        const previous = { goals: state.goals, syndicates: state.syndicates, inventory: state.inventory };
        try {
            state.goals = goals.map(storedGoal);
            state.syndicates = [STEEL_MERIDIAN];
            state.inventory = { ...state.inventory, counts: { [morphics]: 1, [HIDDEN_TAU_RESOURCE]: 1 } };

            const panels = { personal: "Personal Goals", requirements: "Syndicate sacrifices", combined: "Combined Foundry materials" } as const;
            for (const tab of ["personal", "requirements", "combined", "personal"] as const) {
                view.tab = tab;
                const markup = renderToStaticMarkup(createElement(Goals));
                expect(loadHtml(markup)("h2").text()).toContain(panels[tab]);
                expect(headerStats(markup, ["Tracked goals", "Active", "Completed", "Remaining"])).toEqual(["3", "2", "1", "3"]);
                if (tab === "combined") {
                    const $ = loadHtml(markup);
                    expect($("li").filter((_, row) => $(row).text().includes("Steel Meridian → Rank 1")).text()).toContain("2 missing");
                    expect($("button").filter((_, button) => $(button).text() === "View Farming routes")).toHaveLength(1);
                }
            }

            const farming = renderToStaticMarkup(createElement(Requirements));
            expect(headerStats(farming, ["Active goals"])).toEqual(["2"]);
            const relics = renderToStaticMarkup(createElement(Relics));
            expect(headerStats(relics, ["Active goals", "Target parts"])).toEqual(["2", "1"]);
        } finally {
            Object.assign(state, previous);
            view.tab = "personal";
        }
    });
});
