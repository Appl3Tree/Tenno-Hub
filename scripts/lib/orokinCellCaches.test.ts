import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildOrokinCellCacheReviews, reconcileOrokinCellCaches } from "./orokinCellCaches";

const snapshot = (file: string) => JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
const routes = (snapshot("public/data/acquisition-routes.v2.auto.json.gz") as { acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const crosswalk = snapshot("scripts/data/acquisition-overhaul/orokin-cell-cache-crosswalk.v1.auto.json.gz") as {
    previous: AcquisitionRoute[]; officialSha256: string };
const official = snapshot("scripts/data/official-drop-rows.v1.json.gz") as {
    rows: Parameters<typeof reconcileOrokinCellCaches>[1]; sha256: string };
const nodes = JSON.parse(readFileSync("external/warframe-items/raw/Node.json", "utf8"));

describe("Orokin Cell cache rewards", () => {
    it("preserves every published quantity slot and flags unconfirmed node access", () => {
        const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/OrokinCell" && r.context.gameMode === "Caches");
        expect(current).toHaveLength(34);
        expect(current.filter(r => classifyRouteAvailability(r) === "permanent")).toHaveLength(22);
        expect(current.filter(r => r.availability === "unknown")).toHaveLength(12);
        expect(buildOrokinCellCacheReviews(routes)).toHaveLength(18);
        expect(reconcileOrokinCellCaches(crosswalk.previous, official.rows, official.sha256, nodes).routes)
            .toHaveLength(34);
    });
    it("rejects a missing or duplicated published slot", () => {
        expect(() => reconcileOrokinCellCaches(crosswalk.previous.slice(1), official.rows, official.sha256, nodes))
            .toThrow("Orokin Cell cache coverage changed");
        expect(() => reconcileOrokinCellCaches([...crosswalk.previous, crosswalk.previous[0]!], official.rows, official.sha256, nodes))
            .toThrow("Review Orokin Cell cache slot");
    });
});
