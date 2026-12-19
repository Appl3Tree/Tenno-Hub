import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditKahlStockRoutes, BREAK_NARMER_SOURCE_ID, KAHL_STOCK_ID } from "../lib/kahlStockRoutes";

const parsedRoutes: { acquisitionRoutes: AcquisitionRoute[] } = JSON.parse(
    gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"),
);
const routes = parsedRoutes.acquisitionRoutes;

describe("Kahl's Garrison Stock (KahlCreds) acquisition", () => {
    it("provides permanent weekly Break Narmer mission route with Veilbreaker prerequisite", () => {
        expect(() => auditKahlStockRoutes(routes, FULL_CATALOG.recordsById)).not.toThrow();
        const stockRoutes = routes.filter((r) => r.rewardItemId === KAHL_STOCK_ID);
        expect(stockRoutes).toHaveLength(1);
        const route = stockRoutes[0]!;
        expect(route.sourceId).toBe(BREAK_NARMER_SOURCE_ID);
        expect(route.quantityMin).toBe(15);
        expect(route.quantityMax).toBe(105);
        expect(route.prerequisites).toEqual([{ kind: "quest", id: "quest_veilbreaker" }]);
        expect(classifyRouteAvailability(route)).toBe("permanent");
    });

    it("rejects missing or tampered Stock routes", () => {
        expect(() => auditKahlStockRoutes(routes.filter((r) => r.rewardItemId !== KAHL_STOCK_ID), FULL_CATALOG.recordsById)).toThrow();
    });
});
