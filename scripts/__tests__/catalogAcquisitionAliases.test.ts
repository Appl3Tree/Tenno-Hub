import { describe, expect, it } from "vitest";
import { buildCatalogAcquisitionAliases, canonicalizeAcquisitionRewards } from "../lib/catalogAcquisitionAliases";

describe("catalog acquisition aliases", () => {
    it("rejects incomplete Orokin blueprint alias evidence", () => {
        expect(() => buildCatalogAcquisitionAliases({
            "items:/Lotus/StoreItems/Types/Recipes/Components/OrokinCatalystBlueprint": { displayName: "Orokin Catalyst Blueprint" },
        })).toThrow("Orokin blueprint alias changed");
    });
    it("aliases only exact paths with matching names and preserves distinct records", () => {
        const aliases = buildCatalogAcquisitionAliases({
            "items:/Lotus/A": { displayName: "A" }, "mods:/Lotus/A": { displayName: "A" },
            "items:/Lotus/B": { displayName: "B" }, "mods:/Lotus/B": { displayName: "Other" },
            "items:/Lotus/C": { displayName: "A" }, "rivens:/Lotus/A": { displayName: "A" },
        });
        expect(aliases).toEqual({ "items:/Lotus/A": "mods:/Lotus/A", "rivens:/Lotus/A": "mods:/Lotus/A" });
        expect(canonicalizeAcquisitionRewards([{ rewardItemId: "items:/Lotus/A", sourceId: "s" }], aliases))
            .toEqual([{ rewardItemId: "mods:/Lotus/A", sourceId: "s" }]);
    });
});
