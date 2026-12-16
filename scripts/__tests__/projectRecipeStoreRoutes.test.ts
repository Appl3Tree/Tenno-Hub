import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { projectRecipeStoreRoutes } from "../lib/projectRecipeStoreRoutes";

describe("blueprint inventory wrappers", () => {
    const base = { id: "items:/Lotus/Types/Recipes/Components/TestBlueprint", path: "/Lotus/Types/Recipes/Components/TestBlueprint",
        source: "items", displayName: "Test Blueprint" };
    const wrapper = { id: "items:/Lotus/StoreItems/Types/Recipes/Components/TestBlueprint",
        path: "/Lotus/StoreItems/Types/Recipes/Components/TestBlueprint", source: "items", displayName: "Testblueprint",
        raw: { rawAlecaFrame: {} } };
    const route = { id: "route:base", rewardItemId: base.id, sourceId: "data:sortie", evidence: [{ source: "official" }] } as unknown as AcquisitionRoute;

    it("projects exact blueprint paths with provenance and stable IDs", () => {
        const projected = projectRecipeStoreRoutes([route], [base, wrapper]);
        expect(projected).toHaveLength(1);
        expect(projected[0]).toMatchObject({ rewardItemId: wrapper.id, sourceId: "data:sortie",
            evidence: [{ source: "official" }, { source: "alecaframe", recordPath: wrapper.path }] });
        expect(projectRecipeStoreRoutes([route], [wrapper, base])[0]?.id).toBe(projected[0]?.id);
    });
    it("rejects unrelated paths and conflicting names", () => {
        expect(projectRecipeStoreRoutes([route], [base, { ...wrapper, displayName: "Other Blueprint" }])).toHaveLength(0);
        expect(projectRecipeStoreRoutes([route], [base, { ...wrapper, path: wrapper.path.replace("Components", "Other") }])).toHaveLength(0);
        expect(projectRecipeStoreRoutes([route], [base, { ...wrapper, path: wrapper.path.replace("TestBlueprint", "Test") }])).toHaveLength(0);
    });
});
