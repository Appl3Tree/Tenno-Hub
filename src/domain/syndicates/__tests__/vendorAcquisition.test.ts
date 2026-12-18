import { describe, expect, it } from "vitest";
import { SOURCE_INDEX } from "../../../catalog/sources/sourceCatalog";
import { getAcquisitionByCatalogId } from "../../../catalog/items/itemAcquisition";
import { SY } from "../../ids/syndicateIds";
import type { CatalogId } from "../../catalog/loadFullCatalog";
import { getOfferingRankGate } from "../offeringRankGate";
import { evaluateSyndicateAcquisitionRoute, getSyndicateAcquisitionRoutes, getSyndicatePurchaseDetails, getSyndicateSourcePrerequisites, SYNDICATE_SOURCE_IDS } from "../vendorAcquisition";
import { PR } from "../../ids/prereqIds";

describe("shared syndicate acquisition", () => {
    it("registers every vendor route and gates both Tau sources on the quest", () => {
        for (const source of Object.values(SYNDICATE_SOURCE_IDS)) expect(SOURCE_INDEX[source as keyof typeof SOURCE_INDEX]).toBeDefined();
        for (const id of [SY.FORNAX_ALLIANCE, SY.CLEAVING_GLAIVE]) {
            const source = SOURCE_INDEX[SYNDICATE_SOURCE_IDS[id] as keyof typeof SOURCE_INDEX];
            expect(source.prereqIds).toContain("quest_tau");
        }
    });
    it("uses the same canonical item for both vendors and the shared acquisition index", () => {
        const id = "items:/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem" as CatalogId;
        const shared = getSyndicateAcquisitionRoutes(id);
        expect(shared.length).toBeGreaterThan(1);
        const sources = getAcquisitionByCatalogId(id)?.sources ?? [];
        for (const route of shared) expect(sources).toContain(route.sourceId);
    });
    it("keeps unverified gates and balances unknown and evaluates known costs", () => {
        expect(getOfferingRankGate({ name: "Virmink Pheromone Synthesizer", rankRequired: 1 }, "biz", SY.SOLARIS_UNITED))
            .toMatchObject({ kind: "rank", rank: 1, source: "catalog", sourceUrl: "https://wiki.warframe.com/w/Module%3AVendors/data" });
        expect(getOfferingRankGate({ name: "Unlisted" }, "helamek", SY.FORNAX_ALLIANCE)).toEqual({ kind: "unknown" });
        expect(getOfferingRankGate({ name: "Unlisted" }, "main", SY.CEPHALON_SIMARIS)).toMatchObject({ kind: "none" });
        const route = { sourceId: "data:vendor/syndicate/steel-meridian", syndicateId: SY.STEEL_MERIDIAN,
            vendorId: "main", vendorName: "Steel Meridian", gate: { kind: "rank" as const, rank: 3, source: "catalog" as const },
            costs: [{ kind: "standing" as const, amount: 100 }], rotating: false, prerequisiteIds: [] };
        const inventory = { credits: 0, platinum: 0, counts: {} };
        const state = { id: SY.STEEL_MERIDIAN, name: "Steel Meridian", rank: 2, rawStanding: 50_000, standingKnown: false };
        expect(evaluateSyndicateAcquisitionRoute(route, { [state.id]: state }, inventory)).toMatchObject({ rank: "locked", funds: "unknown" });
        expect(evaluateSyndicateAcquisitionRoute(route, { [state.id]: { ...state, rank: 3, standingKnown: true, standing: 99 } }, inventory))
            .toMatchObject({ rank: "eligible", funds: "insufficient" });
        expect(evaluateSyndicateAcquisitionRoute(route, { [state.id]: { ...state, rank: 3, standingKnown: true, standing: 100 } }, inventory))
            .toMatchObject({ rank: "eligible", funds: "sufficient" });
    });
    it("applies item-specific quest gates to the shared source", () => {
        const id = "items:/Lotus/Types/Recipes/Weapons/TeshinGlaiveBlueprint";
        const source = SYNDICATE_SOURCE_IDS[SY.CEPHALON_SIMARIS];
        expect(getSyndicateSourcePrerequisites(id, source, {})).toMatchObject({ accessible: false, missing: [PR.WAR_WITHIN] });
        expect(getSyndicateSourcePrerequisites(id, "data:vendor/syndicate/cephalon-simaris", {}))
            .toMatchObject({ accessible: false, missing: [PR.WAR_WITHIN] });
        expect(getSyndicateSourcePrerequisites(id, source, { [PR.WAR_WITHIN]: true }).accessible).toBe(true);
    });
    it("recalculates shared purchase details after inventory and prerequisite edits", () => {
        const id = "items:/Lotus/Types/Recipes/Weapons/TeshinGlaiveBlueprint";
        const before = getSyndicatePurchaseDetails(id, {}, { counts: { [id]: 0 } }, {});
        const after = getSyndicatePurchaseDetails(id, {}, { counts: { [id]: 1 } }, { [PR.WAR_WITHIN]: true });
        const simarisBefore = before.find(p => p.route.syndicateId === SY.CEPHALON_SIMARIS);
        const simarisAfter = after.find(p => p.route.syndicateId === SY.CEPHALON_SIMARIS);
        expect(simarisBefore).toMatchObject({ access: { owned: false }, missingPrerequisites: [PR.WAR_WITHIN] });
        expect(simarisAfter).toMatchObject({ access: { owned: true }, missingPrerequisites: [] });
    });
});
