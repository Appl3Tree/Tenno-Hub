import { describe, expect, it } from "vitest";
import { prepareCatalogSearchIndex, searchPreparedCatalogIndex } from "../catalogSearchIndex";
import type { SearchEntityResult } from "../globalSearch";

const entries: SearchEntityResult[] = [
    { kind: "item", id: "1", name: "Pyrol", subtitle: "Resources", summary: "A metal", keywords: ["Gem"] },
    { kind: "item", id: "2", name: "Pyrotic Alloy", subtitle: "Components", summary: "Forged from Pyrol", keywords: ["Gem"] },
    { kind: "arcane", id: "3", name: "Éther", subtitle: "Arcane", summary: "", keywords: ["Rare"] },
];

describe("prepared catalog search", () => {
    const index = prepareCatalogSearchIndex(entries);
    it("ranks exact names above descriptions and honors the limit", () => {
        expect(searchPreparedCatalogIndex(index, "Pyrol", 1).map(r => r.id)).toEqual(["1"]);
        expect(searchPreparedCatalogIndex(index, "Pyrol").map(r => r.id)).toEqual(["1", "2"]);
    });
    it("normalizes accents and punctuation and rejects empty searches", () => {
        expect(searchPreparedCatalogIndex(index, "ether").map(r => r.id)).toEqual(["3"]);
        expect(searchPreparedCatalogIndex(index, "  !!!  ")).toEqual([]);
        expect(searchPreparedCatalogIndex(index, "absent")).toEqual([]);
    });
});
