import { describe, expect, it } from "vitest";
import { buildArcaneBrowseEntries, isBrowsableWfcdArcane } from "../../src/domain/catalog/arcaneBrowseCatalog";

describe("arcane browse catalog", () => {
  it("includes new WFCD arcanes with their category and rank range while preserving legacy entries", () => {
    const legacy = {
      "/Lotus/Old": { name: "Old", categories: ["arcane"], data: { FusionLimit: "QA_LOW" } },
    };
    const source = [
      { uniqueName: "/Lotus/Old", name: "Renamed", category: "Arcanes", type: "Warframe Arcane", levelStats: [{ stats: [] }, { stats: [] }, { stats: [] }, { stats: [] }] },
      { uniqueName: "/Lotus/New", name: "New", category: "Arcanes", type: "Shotgun Arcane", levelStats: [{ stats: [] }, { stats: [] }] },
      { uniqueName: "/Lotus/Operator", name: "Operator", category: "Arcanes", type: "Operator Arcane", levelStats: [{ stats: [] }] },
    ];
    const entries = buildArcaneBrowseEntries(legacy, source);
    expect(entries).toHaveLength(3);
    expect(entries.find((entry) => entry.path === "/Lotus/Old")).toMatchObject({
      name: "Renamed", arcaneCategory: "warframe", maxRank: 3, data: { FusionLimit: "QA_LOW" },
    });
    expect(entries.find((entry) => entry.path === "/Lotus/New")).toMatchObject({ arcaneCategory: "primary", maxRank: 1 });
    expect(entries.find((entry) => entry.path === "/Lotus/Operator")).toMatchObject({ arcaneCategory: "operator", maxRank: 0 });
  });

  it("skips internal listeners and obsolete records without a usable type or Wiki page", () => {
    const internal = { uniqueName: "/Lotus/Listener", name: "Listener", category: "Arcanes", type: "Warframe Arcane", levelStats: [] };
    const obsolete = { uniqueName: "/Lotus/Old", name: "Old", category: "Arcanes", type: "Arcane", levelStats: [{ stats: [] }] };
    const unclassified = { ...obsolete, uniqueName: "/Lotus/Current", wikiaUrl: "https://wiki.warframe.com/w/Current" };
    expect(isBrowsableWfcdArcane(internal)).toBe(false);
    expect(isBrowsableWfcdArcane(obsolete)).toBe(false);
    expect(isBrowsableWfcdArcane(unclassified)).toBe(true);
    expect(buildArcaneBrowseEntries({}, [internal, obsolete, unclassified])).toHaveLength(1);
  });
});
