import { describe, expect, it } from "vitest";
import { buildRegionalEnemySourceCoverage } from "../lib/regionalEnemySourceCoverage";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { buildRegionResourceSourceResearch } from "../lib/regionResourceSourceResearch";

const research = [{ sourceId: "data:resourcebyavatar/test", status: "pending", officialRowCount: 1,
    rolls: [], candidates: [{ path: "/test", regionBits: 1, possiblePools: ["planet:mars", "planet:ceres"] }],
    nextAction: "Verify" }] as ReturnType<typeof buildRegionResourceSourceResearch>;
const route = { id: "route:regional-enemy-resource/test", sourceId: "data:resourcebyavatar/test", sourceKind: "enemy",
    rewardItemId: "items:salvage", context: { locationLabel: "Mars" } } as unknown as AcquisitionRoute;

describe("regional enemy source coverage", () => {
    it("links documented routes without certifying other candidate regions", () => {
        const result = buildRegionalEnemySourceCoverage([route], research)[0]!;
        expect(result.status).toBe("in progress");
        expect(result.documentedRegions).toEqual([{ location: "Mars", routeIds: [route.id], rewardItemIds: ["items:salvage"] }]);
        expect(result.unverifiedCandidatePools).toEqual(["planet:ceres"]);
    });
    it("rejects routes without an official source record", () => {
        expect(() => buildRegionalEnemySourceCoverage([route], [])).toThrow();
    });
});
