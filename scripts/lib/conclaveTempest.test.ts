import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditConclaveTempest } from "./conclaveTempest";

const readGzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
describe("Conclave Tempest acquisitions", () => {
    it("reconciles vendor projections and retains separate one-time choices", () => {
        const routes: AcquisitionRoute[] = readGzip("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
        const crosswalk = readGzip("scripts/data/acquisition-overhaul/conclave-tempest-crosswalk.v1.auto.json.gz").entries;
        auditConclaveTempest(routes, crosswalk);
        expect(crosswalk).toHaveLength(29);
        const promotions = routes.filter(r => r.id.startsWith("route:conclave-tempest-promotion/"));
        expect(promotions).toHaveLength(26);
        expect(promotions.every(r => r.availability === "unknown" && r.context.availabilityWindow === "One-time promotion reward")).toBe(true);
        for (const entry of crosswalk) {
            const vendor = routes.find(r => r.id === entry.targetId)!;
            expect(classifyRouteAvailability(vendor)).toBe("permanent");
            expect(vendor.prerequisites[0]?.id).toBe("syndicate_conclave_rank3");
        }
    });
});
