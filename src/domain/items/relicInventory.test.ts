import { describe, expect, it } from "vitest";
import { getOwnedRelicCount, getRelicInventoryIds } from "./relicInventory";

describe("relic inventory identities", () => {
    it("counts owned refinements of the exact relic without counting other relics", () => {
        const ids = getRelicInventoryIds("data:relic/axi/a1");
        const other = getRelicInventoryIds("data:relic/axi/a11");
        expect(ids.length).toBeGreaterThan(1);
        expect(other.every((id) => !ids.includes(id))).toBe(true);
        expect(getOwnedRelicCount("Axi A1", { [ids[0]]: 2, [ids[1]]: 1, [other[0]]: 8 })).toBe(3);
        expect(getOwnedRelicCount("Axi missing", { [ids[0]]: 2 })).toBe(0);
        expect(getOwnedRelicCount("", {})).toBe(0);
    });
});
