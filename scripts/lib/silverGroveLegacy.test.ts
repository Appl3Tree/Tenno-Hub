import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isInternalFarmingRecord } from "../../src/domain/items/internalFarmingRecord";

const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const plant = "items:/Lotus/Types/Items/Plants/MiscItems/UnCommonDayPlantItem";
const legacy = "items:/Lotus/Types/Keys/FairyQuest/FairyQuestKeyChain";
const blueprint = "items:/Lotus/Types/Keys/FairyQuestKeyBlueprint";

describe("Silver Grove legacy quest records", () => {
    it("does not present the quest key as a craftable item", () => {
        const recipes = readJson("src/data/_generated/farming-crafting-recipes.v1.auto.json");
        const dependencies = readJson("src/data/_generated/farming-crafting-dependencies.v1.auto.json");
        expect(recipes[legacy]).toBeUndefined();
        expect(dependencies[blueprint]).toBeUndefined();
        expect(isInternalFarmingRecord(legacy)).toBe(true);
        expect(isInternalFarmingRecord(blueprint)).toBe(true);
    });
    it("retains the three current Sunlight Dragonlily antitoxin recipes", () => {
        const dependencies = readJson("src/data/_generated/farming-crafting-dependencies.v1.auto.json");
        expect(dependencies[plant].map((d: {outputItemId: string; count: number}) => [d.outputItemId, d.count]).sort())
            .toEqual([
                ["items:/Lotus/Types/Restoratives/Consumable/Toxins/DayUnCommonAntitoxin", 2],
                ["items:/Lotus/Types/Restoratives/Consumable/Toxins/RareAntitoxin", 1],
                ["items:/Lotus/Types/Restoratives/Consumable/Toxins/SoloRareAntitoxin", 4],
            ].sort());
    });
});
