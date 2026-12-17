import { describe, expect, it } from "vitest";
import { buildNonItemDispositions, type NonItemCandidate } from "../lib/nonItemDispositions";

const item: NonItemCandidate = { id: "items:/enemy", name: "Enemy", categories: ["Enemy"], inCatalog: true,
    roles: ["catalog"], routeIds: [], recipeIds: [], dependentCount: 0 };
const raw = [{ uniqueName: "/enemy", name: "Enemy", category: "Enemy" }];

describe("non-item entity dispositions", () => {
    it("retains exact entity identities and source evidence", () => {
        const result = buildNonItemDispositions([item], raw, () => false);
        expect(result[0]).toMatchObject({ id: item.id, status: "verified", disposition: "non-item enemy entity",
            evidence: { recordPath: "/enemy", category: "Enemy" } });
    });
    it("keeps displayable, referenced, mismatched and unconfirmed entities in review", () => {
        for (const candidate of [{ ...item, routeIds: ["route"] }, { ...item, recipeIds: ["recipe"] },
            { ...item, dependentCount: 1 }, { ...item, roles: ["catalog", "route-input"] },
            { ...item, categories: ["Enemy", "Gear"] }, { ...item, name: "Other" }]) {
            expect(buildNonItemDispositions([candidate], raw, () => false)).toHaveLength(0);
        }
        expect(buildNonItemDispositions([item], raw, () => true)).toHaveLength(0);
        expect(buildNonItemDispositions([item], [], () => false)).toHaveLength(0);
    });
});
