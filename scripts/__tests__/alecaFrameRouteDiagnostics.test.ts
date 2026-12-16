import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { buildAlecaFrameRouteDiagnostics } from "../lib/alecaFrameRouteDiagnostics";

describe("AlecaFrame route gap diagnostics", () => {
    const route = (id: string, locationLabel: string, rewardItemId = "items:/Lotus/Test/Item") => ({
        id, rewardItemId, sourceKind: "unknown", context: { tableId: "json/Components.json", locationLabel },
    }) as unknown as AcquisitionRoute;

    it("groups unresolved routes by location syntax, source family and identity coverage", () => {
        const routes = [route("a", "Europa/Paimon (Defense), Rotation B"),
            route("b", "Narmer Thumper"), route("c", "Europa/Paimon (Defense), Rotation B", "items:/Lotus/Test/Other")];
        const result = buildAlecaFrameRouteDiagnostics(routes,
            new Set(["items:/Lotus/Test/Item"]), new Set(["items:/Lotus/Test/Item"]));
        expect(result.total).toBe(3);
        expect(result.dimensions.locationSyntax["region, node and mode"]?.count).toBe(2);
        expect(result.dimensions.locationSyntax["plain source label"]?.count).toBe(1);
        expect(result.dimensions.sourceFamily["Components.json"]?.count).toBe(3);
        expect(result.dimensions.rewardIdentity["canonical identity found"]?.count).toBe(2);
        expect(result.dimensions.alternateRoute["another source covers this item"]?.count).toBe(2);
        expect(result.dimensions.rewardIdentity["identity missing from catalog"]?.examples).toHaveLength(1);
    });
});
