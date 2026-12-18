import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildResourceCacheFamilyReviews, reconcileResourceCacheFamilies } from "./resourceCacheFamilies";

const snapshot = (file: string) => JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
const routes = (snapshot("public/data/acquisition-routes.v2.auto.json.gz") as { acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const crosswalk = snapshot("scripts/data/acquisition-overhaul/resource-cache-families-crosswalk.v1.auto.json.gz") as { previous: AcquisitionRoute[] };
const official = snapshot("scripts/data/official-drop-rows.v1.json.gz") as { rows: Parameters<typeof reconcileResourceCacheFamilies>[1]; sha256: string };
const nodes = JSON.parse(readFileSync("external/warframe-items/raw/Node.json", "utf8"));

describe("resource cache families", () => {
    it("preserves published quantities, rotations and unconfirmed access", () => {
        const reviewed = reconcileResourceCacheFamilies(crosswalk.previous, official.rows, official.sha256, nodes).routes;
        expect(reviewed).toHaveLength(23);
        expect(reviewed.filter(r => classifyRouteAvailability(r) === "permanent")).toHaveLength(16);
        expect(reviewed.filter(r => r.availability === "unknown")).toHaveLength(7);
        expect(reviewed.find(r => r.sourceId === "data:node/lua/plato-caches")?.context.stageLabel).toBe("Open 1 Resource Cache(s)");
        expect(buildResourceCacheFamilyReviews(routes)).toHaveLength(23);
    });
    it("rejects missing or duplicated slots", () => {
        expect(() => reconcileResourceCacheFamilies(crosswalk.previous.slice(1), official.rows, official.sha256, nodes))
            .toThrow("Resource cache coverage changed");
        expect(() => reconcileResourceCacheFamilies([...crosswalk.previous, crosswalk.previous[0]!], official.rows, official.sha256, nodes))
            .toThrow("Resource cache slot");
    });
});
