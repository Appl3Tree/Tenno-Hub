import { describe, expect, it } from "vitest";
import { buildCatalogSharedRequirementPlan } from "../../logic/sharedRequirementCatalog";
import { getSyndicateAcquisitionRoutes } from "../vendorAcquisition";
import { SY } from "../../ids/syndicateIds";

const id = "mods:/Lotus/Powersuits/Paladin/StairwayToHeavenAugmentCard";
describe("account ownership and shared acquisition", () => {
    it("uses the same item for both vendors, gates rank and respects imported ownership", () => {
        const routes = getSyndicateAcquisitionRoutes(id);
        expect(routes.map(route => route.syndicateId)).toEqual(expect.arrayContaining([SY.STEEL_MERIDIAN, SY.NEW_LOKA]));
        const goal = { id: "goal", type: "mod", catalogId: id, qty: 1, isActive: true };
        const syndicates = {
            [SY.STEEL_MERIDIAN]: { id: SY.STEEL_MERIDIAN, name: "Steel Meridian", rank: 0, standing: 0 },
            [SY.NEW_LOKA]: { id: SY.NEW_LOKA, name: "New Loka", rank: 0, standing: 0 },
        };
        const args = { goals: [goal], inventory: { counts: { [id]: 0 } }, completedPrereqs: {}, syndicates };
        const locked = buildCatalogSharedRequirementPlan(args).goals[0];
        expect(locked).toBeDefined();
        const vendorSources = locked!.root.sources.filter(source => source.sourceId.includes("steel-meridian") || source.sourceId.includes("new-loka"));
        expect(vendorSources).toHaveLength(2);
        expect(vendorSources.map(source => source.state)).toEqual(["progression-locked", "progression-locked"]);
        const owned = buildCatalogSharedRequirementPlan({ ...args, inventory: { counts: { [id]: 1 } } });
        expect(owned.goals[0]?.owned).toBe(1);
        expect(owned.acquisitionNeeds.find(need => need.itemId === id)).toBeUndefined();
    });
});
