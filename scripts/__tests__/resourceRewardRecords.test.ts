import { describe, expect, it } from "vitest";
import { getResourceRewardInventoryId, SALVAGE_RESOURCE_ID } from "../../src/domain/catalog/resourceRewardRecords";

describe("resource reward definitions", () => {
    it("groups only reviewed Salvage reward identities for search", () => {
        expect(getResourceRewardInventoryId("items:/Lotus/Types/Items/MiscItems/Salvage1000JunctionReward")).toBe(SALVAGE_RESOURCE_ID);
        expect(getResourceRewardInventoryId("/Lotus/Types/Items/MiscItems/SalvageRaidTutorial")).toBe(SALVAGE_RESOURCE_ID);
        expect(getResourceRewardInventoryId(SALVAGE_RESOURCE_ID)).toBeNull();
        expect(getResourceRewardInventoryId("items:/Lotus/Types/Items/MiscItems/SalvageDecoration")).toBeNull();
    });
});
