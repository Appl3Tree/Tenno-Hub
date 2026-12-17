import { canonicalizeCatalogCounts, getCanonicalCatalogId } from "../catalog/catalogIdentity";
import { getOwnedCountForCatalogId } from "../goals/catalogGoals";
import { describe, expect, it } from "vitest";
import { getOwnedRelicCount, getRelicInventoryIds } from "./relicInventory";

describe("relic inventory identities", () => {
    it("counts both verified Lith G12 catalog paths and all refinements", () => {
        const ids = getRelicInventoryIds("data:relic/lith/g12");
        const first = "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeDBronze";
        const second = "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeEBronze";
        expect(ids).toHaveLength(8);
        expect(ids).toContain(first);
        expect(ids).toContain(second);
        expect(getOwnedRelicCount("Lith G12", { [first]: 2, [second]: 3 })).toBe(5);
        expect(getCanonicalCatalogId(second)).toBe(first);
        expect(canonicalizeCatalogCounts({ [first]: 2, [second]: 3 })).toEqual({ [first]: 5 });
        expect(getOwnedCountForCatalogId(second, { counts: { [first]: 2, [second]: 3 } })).toBe(5);
    });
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
