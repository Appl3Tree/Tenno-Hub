import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { reconcileEnemyResourceCrosswalk } from "../lib/enemyResourceCrosswalk";
import { buildSalvageJunctionTaskRoute } from "../lib/salvageJunctionTaskRoute";

const base = buildSalvageJunctionTaskRoute();
const alias = { ...base.rewardAlias, value: "Neural Sensors" };
const conditional: AcquisitionRoute = { ...base, id: "a", rewardItemId: "items:/Lotus/NeuralSensor", rewardAlias: alias,
    sourceId: "data:enemyitem/raptor", sourceKind: "enemy", evidence: [{ source: "wfcd", dataset: "test", confidence: "verified" }], context: { tableId: "miscItems/Raptor/parent" },
    chance: { kind: "conditional", value: 0.5, semantics: "table-slot", condition: "The enemy drop-table roll occurs.",
        trigger: { kind: "known", value: 0.1, semantics: "independent-roll" } } };
const flat: AcquisitionRoute = { ...conditional, id: "b", sourceId: "data:resourcebyavatar/raptor",
    context: { tableId: "resourceByAvatar/Raptor/parent" }, chance: { kind: "known", value: 0.05, semantics: "independent-roll" } };
const misc = [{ _id: "parent", enemyName: "Raptor", items: [{ _id: "reward", itemName: "Neural Sensors" }] }];
const avatar = [{ _id: "parent", source: "Raptor", items: [{ _id: "reward", item: "Neural Sensors" }] }];

describe("enemy resource crosswalk", () => {
    it("merges matching exact parent and reward identities without summing rates", () => {
        const result = reconcileEnemyResourceCrosswalk([conditional, flat], misc, avatar);
        expect(result.merged).toBe(1);
        expect(result.routes[0]?.chance).toEqual(conditional.chance);
        expect(result.routes[0]?.id).toBe("b");
    });
    it("retains disagreement and refuses unrelated identities", () => {
        const conflict = { ...flat, chance: { kind: "known", value: 0.2, semantics: "independent-roll" } } as AcquisitionRoute;
        expect(reconcileEnemyResourceCrosswalk([conditional, conflict], misc, avatar).routes[0]?.chance.kind).toBe("unknown");
        expect(reconcileEnemyResourceCrosswalk([conditional, flat], misc, [{ ...avatar[0], _id: "other" }]).merged).toBe(0);
    });
});
