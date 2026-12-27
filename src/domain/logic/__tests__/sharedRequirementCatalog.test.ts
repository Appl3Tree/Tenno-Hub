import { describe, expect, it } from "vitest";
import { PR } from "../../ids/prereqIds";
import { SY } from "../../ids/syndicateIds";
import { buildCatalogSharedRequirementPlan, getWfcdRequirementRecipes } from "../sharedRequirementCatalog";

const RHINO_PRIME = "items:/Lotus/Powersuits/Rhino/RhinoPrime";
const RHINO_PRIME_BLUEPRINT = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeBlueprint";
const RHINO_PRIME_HELMET = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetComponent";
const RHINO_PRIME_HELMET_BLUEPRINT = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetBlueprint";
const RHINO_PRIME_CHASSIS_BLUEPRINT = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisBlueprint";
const RHINO_PRIME_SYSTEMS_BLUEPRINT = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeSystemsBlueprint";
const AKLEX = "items:/Lotus/Weapons/Tenno/Akimbo/AkLexPistols";
const LEX = "items:/Lotus/Weapons/Tenno/Pistol/HeavyPistol";
const TAU_PERITA_RESOURCE = "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon";

type ChildNode = { itemId: string; children: ChildNode[] };

function walk(children: ChildNode[], output: string[] = []): string[] {
    for (const child of children) {
        output.push(child.itemId);
        walk(child.children, output);
    }
    return output;
}

describe("canonical shared requirement adapter", () => {
    it("shares Lith G12 acquisition and stock across its verified paths", () => {
        const primary = "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeDPlatinum";
        const alternate = "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeEPlatinum";
        const plan = buildCatalogSharedRequirementPlan({
            goals: [{ id: "g12", type: "item", catalogId: alternate, qty: 4, isActive: true }],
            inventory: { counts: { [primary]: 1, [alternate]: 2 } },
            completedPrereqs: { segment_void_relic: true }, spoilerProtection: false,
        });
        expect(plan.itemNeeds).toContainEqual(expect.objectContaining({ itemId: primary, ownedAllocated: 3, remaining: 1 }));
        expect(plan.goals[0]?.root.sources).toContainEqual(expect.objectContaining({ sourceId: "data:relic-refinement" }));
    });
    it("plans refined relics with exact lower qualities, traces and segment access", () => {
        const radiant = "items:/Lotus/Types/Game/Projections/T4VoidProjectionEPlatinum";
        const flawless = "items:/Lotus/Types/Game/Projections/T4VoidProjectionEGold";
        const traces = "items:/Lotus/Types/Items/MiscItems/VoidTearDrop";
        const plan = (segment: boolean) => buildCatalogSharedRequirementPlan({
            goals: [{ id: "relic", type: "item", catalogId: radiant, qty: 1, isActive: true }],
            inventory: { counts: { [flawless]: 1, [traces]: 50 } },
            completedPrereqs: { segment_void_relic: segment }, spoilerProtection: false,
        });
        expect(plan(false).goals[0]?.root.sources).toContainEqual(expect.objectContaining({
            sourceId: "data:relic-refinement", state: "progression-locked",
            missingPrereqs: ["segment_void_relic"],
        }));
        expect(plan(true).goals[0]?.root.sources).toContainEqual(expect.objectContaining({
            sourceId: "data:relic-refinement", state: "available",
            inputOptions: expect.arrayContaining([{ outputQuantity: 1, inputs: [
                { itemId: flawless, count: 1 }, { itemId: traces, count: 50 },
            ] }]),
        }));
    });

    it("allocates imported Forma store IDs and built Forma goals against one stock", () => {
        const canonical = "items:/Lotus/Types/Items/MiscItems/Forma";
        const store = "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma";
        const plan = buildCatalogSharedRequirementPlan({
            goals: [
                { id: "first", type: "item", catalogId: canonical, qty: 1, isActive: true },
                { id: "second", type: "item", catalogId: store, qty: 1, isActive: true },
            ],
            inventory: { counts: { [canonical]: 1, [store]: 1 } }, completedPrereqs: {}, spoilerProtection: false,
        });
        expect(plan.itemNeeds.find(need => need.itemId === canonical)).toMatchObject({
            totalDemand: 2, ownedAllocated: 1, remaining: 1,
        });
        expect(plan.goals.map(goal => goal.itemId)).toEqual([canonical, canonical]);
    });
    it("shows one Holdfasts offer and enforces its documented rank and quest", () => {
        const item = "items:/Lotus/Types/Items/MiscItems/WeaponAmpArcaneUnlocker";
        const sourceId = "data:vendor/zariman/holdfasts";
        const vendorSources = (rank?: number, quest = true) => buildCatalogSharedRequirementPlan({
            goals: [{ id: "adapter", type: "item", catalogId: item, qty: 1, isActive: true }],
            inventory: { counts: {}, credits: 0 },
            completedPrereqs: { [PR.HUB_ZARIMAN]: true, [PR.ANGELS_ZARIMAN]: quest },
            syndicates: rank === undefined ? undefined : {
                [SY.THE_HOLDFASTS]: { id: SY.THE_HOLDFASTS, name: "The Holdfasts", rank, standing: 0 },
            },
            accessibilityMode: "ignore-prerequisites",
            spoilerProtection: false,
        }).goals[0]!.root.sources.filter((source) => source.sourceId === sourceId
            || source.sourceId === "data:vendor/syndicate/the-holdfasts");

        expect(vendorSources()).toMatchObject([{
            sourceId, state: "unknown", unconfirmedPrereqs: [PR.SYNDICATE_HOLDFASTS_RANK5],
        }]);
        expect(vendorSources(4)).toMatchObject([{
            sourceId, state: "progression-locked", missingPrereqs: [PR.SYNDICATE_HOLDFASTS_RANK5],
        }]);
        expect(vendorSources(5)).toMatchObject([{ sourceId, state: "available" }]);
        expect(vendorSources(5, false)).toMatchObject([{
            sourceId, state: "progression-locked", missingPrereqs: [PR.ANGELS_ZARIMAN],
        }]);
    });
    it("preserves Rhino Prime output, main blueprint, and all three exact nested part blueprints", () => {
        const recipes = getWfcdRequirementRecipes()[RHINO_PRIME] ?? [];
        expect(recipes).toHaveLength(1);
        expect(recipes[0]?.blueprints).toEqual([
            expect.objectContaining({ itemId: RHINO_PRIME_BLUEPRINT, count: 1, consumption: "consumed" }),
        ]);
        expect(recipes[0]?.ingredients.map((ingredient) => ingredient.itemId)).toContain(RHINO_PRIME_HELMET);

        const plan = buildCatalogSharedRequirementPlan({
            goals: [{ id: "rhino-prime", type: "item", catalogId: RHINO_PRIME, qty: 1, isActive: true }],
            inventory: { counts: {}, credits: 0 },
            completedPrereqs: {},
        });
        const dependencyIds = walk(plan.goals[0]!.root.children);
        expect(dependencyIds).toContain(RHINO_PRIME_BLUEPRINT);
        expect(dependencyIds).toContain(RHINO_PRIME_HELMET_BLUEPRINT);
        expect(dependencyIds).toContain(RHINO_PRIME_CHASSIS_BLUEPRINT);
        expect(dependencyIds).toContain(RHINO_PRIME_SYSTEMS_BLUEPRINT);
        expect(plan.itemNeeds.map((need) => need.itemId)).toEqual(expect.arrayContaining([
            RHINO_PRIME_BLUEPRINT,
            RHINO_PRIME_HELMET_BLUEPRINT,
            RHINO_PRIME_CHASSIS_BLUEPRINT,
            RHINO_PRIME_SYSTEMS_BLUEPRINT,
        ]));
    });

    it("matches exact catalog IDs without using display names to fulfill a blueprint goal", () => {
        const plan = buildCatalogSharedRequirementPlan({
            goals: [
                { id: "crafted", type: "item", catalogId: RHINO_PRIME, qty: 1, isActive: true },
                { id: "helmet-blueprint", type: "item", catalogId: RHINO_PRIME_HELMET_BLUEPRINT, qty: 1, isActive: true },
            ],
            inventory: { counts: { [RHINO_PRIME_HELMET_BLUEPRINT]: 1 }, credits: 0 },
            completedPrereqs: {},
        });

        const blueprintNeed = plan.itemNeeds.find((need) => need.itemId === RHINO_PRIME_HELMET_BLUEPRINT);
        expect(blueprintNeed).toMatchObject({ totalDemand: 2, ownedAllocated: 1, remaining: 1 });
        expect(blueprintNeed?.contributions).toEqual(expect.arrayContaining([
            { goalId: "crafted", quantity: 1 },
            { goalId: "helmet-blueprint", quantity: 1 },
        ]));
    });

    it("normalizes Aklex's two Lex inputs as one exact aggregated weapon dependency", () => {
        const recipe = (getWfcdRequirementRecipes()[AKLEX] ?? []).find((candidate) => candidate.ingredients.some((ingredient) => ingredient.itemId === LEX));
        expect(recipe?.ingredients.filter((ingredient) => ingredient.itemId === LEX)).toEqual([{ itemId: LEX, count: 2 }]);

        const plan = buildCatalogSharedRequirementPlan({
            goals: [{ id: "aklex", type: "item", catalogId: AKLEX, qty: 1, isActive: true }],
            inventory: { counts: {}, credits: 0 },
            completedPrereqs: {},
            planPreferenceByItem: { [AKLEX]: "craft" },
        });
        expect(plan.itemNeeds).toContainEqual(expect.objectContaining({
            itemId: LEX,
            totalDemand: 2,
            remaining: 2,
            goalIds: ["aklex"],
        }));
    });

    it("does not let ignore-prerequisites bypass spoiler protection for Tau item paths", () => {
        const protectedPlan = buildCatalogSharedRequirementPlan({
            goals: [{ id: "tau-resource", type: "item", catalogId: TAU_PERITA_RESOURCE, qty: 1, isActive: true }],
            inventory: { counts: {} },
            completedPrereqs: {},
            accessibilityMode: "ignore-prerequisites",
            spoilerProtection: true,
        });
        expect(protectedPlan.goals[0]?.root.name).toBe("Spoiler-protected item");
        expect(protectedPlan.acquisitionNeeds).toEqual([]);

        const revealedPlan = buildCatalogSharedRequirementPlan({
            goals: [{ id: "tau-resource", type: "item", catalogId: TAU_PERITA_RESOURCE, qty: 1, isActive: true }],
            inventory: { counts: {} },
            completedPrereqs: {},
            accessibilityMode: "ignore-prerequisites",
            spoilerProtection: false,
        });
        expect(revealedPlan.goals[0]?.root.name).toBe("Distilled Lashali");
    });

    it("derives pending from inventory.foundryCounts with cache isolation, explicit override, and spoiler policy", () => {
        const canonicalForma = "items:/Lotus/Types/Items/MiscItems/Forma";
        const storeAliasForma = "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma";

        // 1. Central derivation from foundryCounts (including alias canonicalization) without double allocation across two goals.
        const withOnePending = buildCatalogSharedRequirementPlan({
            goals: [
                { id: "rhino", type: "item", catalogId: RHINO_PRIME, qty: 1, isActive: true, priority: 2 },
                { id: "helmet", type: "item", catalogId: RHINO_PRIME_HELMET, qty: 1, isActive: true, priority: 1 },
            ],
            inventory: {
                counts: {},
                foundryCounts: { [RHINO_PRIME_HELMET]: 1 },
                credits: 100_000,
            },
            completedPrereqs: {},
            spoilerProtection: false,
        });
        const helmetNeed = withOnePending.itemNeeds.find((need) => need.itemId === RHINO_PRIME_HELMET);
        expect(helmetNeed).toMatchObject({ totalDemand: 2, ownedAllocated: 0, pending: 1, remaining: 2 });
        const helmetBpNeed = withOnePending.itemNeeds.find((need) => need.itemId === RHINO_PRIME_HELMET_BLUEPRINT);
        expect(helmetBpNeed).toMatchObject({ totalDemand: 1, remainingToPlan: 1, goalIds: ["helmet"] });

        // 2. Cache key must distinguish changed foundryCounts and explicit pendingCrafts override (including []).
        const withTwoPending = buildCatalogSharedRequirementPlan({
            goals: [
                { id: "rhino", type: "item", catalogId: RHINO_PRIME, qty: 1, isActive: true, priority: 2 },
                { id: "helmet", type: "item", catalogId: RHINO_PRIME_HELMET, qty: 1, isActive: true, priority: 1 },
            ],
            inventory: {
                counts: {},
                foundryCounts: { [RHINO_PRIME_HELMET]: 2 },
                credits: 100_000,
            },
            completedPrereqs: {},
            spoilerProtection: false,
        });
        expect(withTwoPending).not.toBe(withOnePending);
        expect(withTwoPending.itemNeeds.find((need) => need.itemId === RHINO_PRIME_HELMET_BLUEPRINT)).toBeUndefined();

        const explicitEmptyOverride = buildCatalogSharedRequirementPlan({
            goals: [{ id: "forma", type: "item", catalogId: canonicalForma, qty: 1, isActive: true }],
            inventory: { counts: {}, foundryCounts: { [storeAliasForma]: 1 }, credits: 100_000 },
            pendingCrafts: [],
            completedPrereqs: {},
            spoilerProtection: false,
        });
        expect(explicitEmptyOverride.goals[0]).toMatchObject({ owned: 0, pending: 0, remaining: 1 });
        expect(explicitEmptyOverride.goals[0]?.root.remainingToPlan).toBe(1);
        expect(explicitEmptyOverride.goals[0]?.status).not.toBe("pending");

        const explicitOverride = buildCatalogSharedRequirementPlan({
            goals: [{ id: "forma", type: "item", catalogId: canonicalForma, qty: 2, isActive: true }],
            inventory: { counts: {}, foundryCounts: { [storeAliasForma]: 1 }, credits: 100_000 },
            pendingCrafts: [{ itemId: canonicalForma, quantity: 2 }],
            completedPrereqs: {},
            spoilerProtection: false,
        });
        expect(explicitOverride.goals[0]).toMatchObject({ owned: 0, pending: 2, remaining: 2, status: "pending" });

        const aliasDerived = buildCatalogSharedRequirementPlan({
            goals: [{ id: "forma", type: "item", catalogId: canonicalForma, qty: 1, isActive: true }],
            inventory: { counts: {}, foundryCounts: { [storeAliasForma]: 1 }, credits: 100_000 },
            completedPrereqs: {},
            spoilerProtection: false,
        });
        expect(aliasDerived.goals[0]).toMatchObject({ owned: 0, pending: 1, remaining: 1, status: "pending" });
        expect(aliasDerived.acquisitionNeeds).toEqual([]);

        // 3. Spoiler policy filters hidden foundryCounts when spoilerProtection is enabled.
        const spoilerProtectedPending = buildCatalogSharedRequirementPlan({
            goals: [{ id: "tau", type: "item", catalogId: TAU_PERITA_RESOURCE, qty: 1, isActive: true }],
            inventory: { counts: {}, foundryCounts: { [TAU_PERITA_RESOURCE]: 1 } },
            completedPrereqs: {},
            spoilerProtection: true,
        });
        expect(spoilerProtectedPending.goals[0]?.pending).toBe(0);

        const spoilerRevealedPending = buildCatalogSharedRequirementPlan({
            goals: [{ id: "tau", type: "item", catalogId: TAU_PERITA_RESOURCE, qty: 1, isActive: true }],
            inventory: { counts: {}, foundryCounts: { [TAU_PERITA_RESOURCE]: 1 } },
            completedPrereqs: {},
            spoilerProtection: false,
        });
        expect(spoilerRevealedPending.goals[0]).toMatchObject({ pending: 1, status: "pending" });
    });
});
