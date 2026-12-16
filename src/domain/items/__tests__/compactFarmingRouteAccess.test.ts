import { describe, expect, it } from "vitest";
import { getCompactFarmingRouteAccess, packFarmingRouteAccess } from "../compactFarmingRouteAccess";
import type { FarmingRouteAccess } from "../routeAvailabilityClassification";

describe("compact farming route access", () => {
    it("round trips access states and filters by source without losing gates", () => {
        const rows: FarmingRouteAccess[] = [
            { sourceId: "data:node/earth/test", availability: "permanent", prerequisitesDisposition: "unknown", prerequisites: [] },
            { sourceId: "data:dojo/research", availability: "unknown", prerequisitesDisposition: "partially-known",
                prerequisites: [{ kind: "other", id: "system_clan_dojo_access" }] },
        ];
        const data = packFarmingRouteAccess({ first: rows, second: rows });
        expect(data.entries).toHaveLength(2);
        expect(getCompactFarmingRouteAccess(data, "first")).toEqual(rows);
        expect(getCompactFarmingRouteAccess(data, "second", "data:dojo/research")).toEqual([rows[1]]);
        expect(getCompactFarmingRouteAccess(data, "missing")).toEqual([]);
    });
});
