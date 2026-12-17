import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditLandingCraftDrops, reconcileLandingCraftDrops } from "../lib/reconcileLandingCraftDrops";

const path = "/Lotus/Types/Recipes/LandingCraftRecipes/BlueSky/BlueSkyAvionicsBlueprint";
const route = { id: "official-route:test", rewardItemId: "items:" + path,
    rewardAlias: { value: "Scimitar Avionics Blueprint" }, sourceKind: "enemy", sourceId: "data:enemydrop/zanuka-hunter",
    context: {}, quantityMin: null, quantityMax: null,
    chance: { kind: "conditional", value: 0.1765, semantics: "table-slot", condition: "Source drop roll",
        trigger: { kind: "known", value: 0.5, semantics: "independent-roll" } },
    inputs: [], costs: [], prerequisites: [], availability: "unknown",
    evidence: [{ source: "public-export", recordPath: path },
        { source: "official", recordKey: "Blueprint/Item Drops by Source" }] } as unknown as AcquisitionRoute;
const row: OfficialRow = { section: "Blueprint/Item Drops by Source", sourceId: route.sourceId,
    label: route.rewardAlias.value, chance: 0.1765, trigger: 0.5 };

describe("landing craft blueprint drops", () => {
    it("retains the conditional roll and records the encounter requirement", () => {
        const result = reconcileLandingCraftDrops([route], [row], new Set());
        const updated = result.routes[0]!;
        expect(updated).toMatchObject({ chance: route.chance, quantityMin: 1, quantityMax: 1, costsDisposition: "none",
            prerequisites: [{ kind: "other", id: "activity/assassin-death-mark-or-beacon" }] });
        expect(classifyRouteAvailability(updated)).toBe("permanent");
        expect(classifyRouteAvailability({ ...updated, evidence: [] })).toBe("unknown");
        expect(() => auditLandingCraftDrops(result.routes, [row])).not.toThrow();
    });
    it("keeps mismatched, protected and uncorroborated encounters unchanged", () => {
        expect(reconcileLandingCraftDrops([route], [{ ...row, trigger: 0.2 }], new Set()).routes).toEqual([route]);
        expect(reconcileLandingCraftDrops([route], [row], new Set([route.id])).routes).toEqual([route]);
        const hunhow = { ...route, sourceId: "data:enemydrop/hunhow" };
        expect(reconcileLandingCraftDrops([hunhow], [{ ...row, sourceId: hunhow.sourceId }], new Set()).routes).toEqual([hunhow]);
    });
});
