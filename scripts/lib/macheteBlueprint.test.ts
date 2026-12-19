import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditMacheteBlueprint, macheteBlueprintId, reconcileMacheteBlueprint } from "./macheteBlueprint";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
describe("Machete blueprint", () => {
    it("keeps the retired sale separate from the conditional current methods", () => {
        auditMacheteBlueprint(routes);
        const methods = routes.filter(r => r.rewardItemId === macheteBlueprintId);
        expect(methods).toHaveLength(3);
        expect(classifyRouteAvailability(methods.find(r => r.sourceId === "data:market/credits")!)).toBe("retired");
        expect(methods.find(r => r.sourceId === "data:vendor/simaris")?.context.variant).toContain("after obtaining Machete");
        expect(methods.find(r => r.sourceId === "data:system/daily-tribute")?.chance).toMatchObject({ kind: "unknown", reasonCode: "not-published" });
    });
    it("rejects a missing acquisition method", () => {
        expect(() => reconcileMacheteBlueprint(routes.filter(r => !(r.rewardItemId === macheteBlueprintId && r.sourceId === "data:vendor/simaris")))).toThrow();
    });
});
