import { describe, expect, it } from "vitest";

import { getAllRelicRewardItemIds, getRelicByKey, scoreRelicsForItems } from "../catalog/relicCatalog";

describe("exact relic reward identities", () => {
    it("loads canonical reward IDs and scores them without matching display labels", () => {
        const relic = getRelicByKey("axi a20");
        expect(relic).toBeTruthy();
        expect(getAllRelicRewardItemIds().length).toBeGreaterThan(0);

        const reward = relic!.rewards.find((row) => row.itemName === "Cedo Prime Stock");
        expect(reward?.catalogId).toMatch(/^items:\/Lotus\//);
        expect(scoreRelicsForItems(new Set([reward!.itemName]))).toEqual([]);

        const scored = scoreRelicsForItems(new Set([reward!.catalogId!]))
            .find((row) => row.relic.key === relic!.key);
        expect(scored?.matchedItems).toContainEqual(expect.objectContaining({ catalogId: reward!.catalogId }));
    });

    it("derives slot rarity from odds so common slots are not mislabeled", () => {
        const relic = getRelicByKey("axi a20");
        expect(relic).toBeTruthy();

        const cedomStock = relic!.rewards.find((reward) => reward.itemName === "Cedo Prime Stock");
        const daikyuString = relic!.rewards.find((reward) => reward.itemName === "Daikyu Prime String");
        const alternoxBlueprint = relic!.rewards.find((reward) => reward.itemName === "Alternox Prime Blueprint");

        expect(cedomStock?.rarity).toBe("Common");
        expect(daikyuString?.rarity).toBe("Common");
        expect(alternoxBlueprint?.rarity).toBe("Rare");
    });

    it("retains Hotfix 45.0.5 Catulast relics (Lith N27, Lith O8, Neo D11) in the relic catalog", () => {
        for (const key of ["lith n27", "lith o8", "neo d11"]) {
            const relic = getRelicByKey(key);
            expect(relic, `missing ${key}`).toBeTruthy();
            expect(relic!.rewards.length).toBeGreaterThanOrEqual(6);
        }
    });
});
