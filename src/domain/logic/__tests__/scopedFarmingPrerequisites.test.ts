import { describe, expect, it } from "vitest";
import type { FarmingRouteAccess } from "../../items/routeAvailabilityClassification";
import { evaluateScopedFarmingPrerequisites } from "../sourcePrerequisiteAccess";

function route(ids: string[], disposition: FarmingRouteAccess["prerequisitesDisposition"] = "known"): FarmingRouteAccess {
    return { sourceId: "data:test", availability: "unknown", prerequisitesDisposition: disposition,
        prerequisites: ids.map((id) => ({ kind: "quest", id })) };
}

describe("scoped farming prerequisites", () => {
    const tracked = new Set(["a", "b", "shared", "mastery_rank_5"]);
    it("does not require both of two alternative gates", () => {
        expect(evaluateScopedFarmingPrerequisites([route(["a"]), route(["b"])], { a: true }, tracked))
            .toMatchObject({ locked: false, missing: [], completeAccessible: true });
        expect(evaluateScopedFarmingPrerequisites([route(["shared", "a"]), route(["shared", "b"])], {}, tracked))
            .toMatchObject({ locked: true, missing: ["shared"] });
        expect(evaluateScopedFarmingPrerequisites([route(["a"]), route(["b"])], {}, tracked))
            .toMatchObject({ locked: true, missing: [] });
    });
    it("keeps unknown gates and unsupported thresholds unresolved", () => {
        expect(evaluateScopedFarmingPrerequisites([route(["untracked"], "partially-known")], {}, tracked))
            .toMatchObject({ locked: false, completeAccessible: false, supportedAccessible: false });
        const mastery = { ...route([]), prerequisites: [{ kind: "mastery" as const, id: "mastery_rank_5", minimum: 5 }] };
        expect(evaluateScopedFarmingPrerequisites([mastery], {}, tracked)).toMatchObject({ locked: true, missing: ["mastery_rank_5"] });
        expect(evaluateScopedFarmingPrerequisites([mastery], { mastery_rank_5: true }, tracked)).toMatchObject({ completeAccessible: true });
    });
});
