import { describe, expect, it } from "vitest";
import { FACTION_INITIATIONS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import { deriveCompletedMap } from "../../src/domain/logic/syndicatePrereqs";
import { evaluateFarmingRouteAccess } from "../../src/domain/logic/sourcePrerequisiteAccess";
import { getCompactFarmingRouteAccess, type CompactFarmingRouteAccess } from "../../src/domain/items/compactFarmingRouteAccess";
import { describeAcquisitionChance } from "../../src/components/acquisition/acquisitionPresentation";
import { SOURCE_INDEX } from "../../src/catalog/sources/sourceCatalog";
import routeAccess from "../../src/data/_generated/farming-route-access.v2.auto.json";

describe("faction Specter access", () => {
    it("distinguishes unpublished chances from unresolved research", () => {
        expect(describeAcquisitionChance({ kind: "unknown", reasonCode: "not-published", reason: "Per-unit rate" }))
            .toContain("Chance not published");
        expect(describeAcquisitionChance({ kind: "unknown", reason: "Identity conflict" })).toContain("Chance not established");
    });
    it("requires negative standing for each registered death squad source", () => {
        const stems = ["Roller", "CorruptedLancer", "ShieldDrone", "Moa", "Charger", "AncientHealer"];
        for (const [index, faction] of FACTION_INITIATIONS.entries()) {
            const source = "data:syndicate/death-squad/" + faction.slug;
            const item = "items:/Lotus/Types/Recipes/Components/" + stems[index] + "BallBlueprint";
            const rows = getCompactFarmingRouteAccess(routeAccess as unknown as CompactFarmingRouteAccess, item, source);
            expect(SOURCE_INDEX[source as keyof typeof SOURCE_INDEX]).toBeDefined();
            expect(rows).toHaveLength(1);
            const state = { id: faction.syndicateId, name: faction.name, rank: -1, standing: 0 };
            const tracked = new Set([faction.disfavorId]);
            const negative = deriveCompletedMap({}, [state]);
            const neutral = deriveCompletedMap({}, [{ ...state, rank: 0 }]);
            expect(evaluateFarmingRouteAccess([], rows, negative, tracked).state).toBe("available");
            expect(evaluateFarmingRouteAccess([], rows, neutral, tracked).state).toBe("progression-locked");
            expect(evaluateFarmingRouteAccess([], rows, {}, tracked).state).toBe("unknown");
        }
    });
});
