import { describe, expect, it } from "vitest";
import { buildCuratedMarketBlueprintRoutes } from "../lib/curatedMarketBlueprintRoutes";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

describe("curated Market blueprint variants", () => {
    it("keeps exact single and ten pack identities and rejects mismatched results", () => {
        const base = "/Lotus/Types/StoreItems/Consumables/";
        const raw = { data: { ProductCategory: "Recipes", resultItemType: "/Lotus/Types/Restoratives/Cipher" } };
        const paths = ["CipherBlueprint", "TenCipherBlueprint", "HundredCipherBlueprint"].map((leaf) => base + leaf);
        const records = Object.fromEntries(paths.map((path) => [`items:${path}`, { path, raw }]));
        const routes = buildCuratedMarketBlueprintRoutes(records);
        expect(routes).toHaveLength(2);
        expect(routes.find((r) => r.rewardItemId.endsWith("/CipherBlueprint"))?.costs).toEqual([{ currencyId: "currency:credits", amount: 500 }]);
        expect(routes.find((r) => r.rewardItemId.endsWith("/TenCipherBlueprint"))?.costs).toEqual([{ currencyId: "currency:credits", amount: 250000 }]);
        expect(routes.every((r) => classifyRouteAvailability(r) === "permanent")).toBe(true);
        records[`items:${paths[0]}`] = { path: paths[0]!, raw: { data: { ...raw.data, resultItemType: "/Lotus/Types/Restoratives/Other" } } };
        expect(buildCuratedMarketBlueprintRoutes(records)).toHaveLength(1);
    });
});
