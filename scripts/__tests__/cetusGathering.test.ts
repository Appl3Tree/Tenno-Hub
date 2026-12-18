import { describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import { CURATED_SOURCES } from "../../src/catalog/sources/curatedSources";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditCetusGathering, buildCetusGatheringReviews, buildOpenWorldMiningRoutes, CETUS_VEIN_RESOURCES } from "../lib/openWorldResourceRoutes";

describe("Plains mining", () => {
    const resources = CETUS_VEIN_RESOURCES.map(([name, suffix, color]) => ({
        name, uniqueName: "/Lotus/Types/Items/Gems/Eidolon/" + suffix,
        description: "Location: Plains of Eidolon (Earth) from " + color + " Mining Veins and Thumpers",
    }));
    const catalog = Object.fromEntries(resources.map(r => ["items:" + r.uniqueName, {}]));
    it("preserves exact vein colors and the rare-gem tool requirement", () => {
        const routes = buildOpenWorldMiningRoutes(resources, catalog);
        auditCetusGathering(routes);
        expect(buildCetusGatheringReviews(routes)).toHaveLength(10);
        expect(CURATED_SOURCES.find(s => s.id === "data:openworld/cetus/mining")?.prereqIds).toEqual([PR.HUB_CETUS]);
        for (const route of routes) {
            expect(classifyRouteAvailability(route)).toBe("permanent");
            expect(classifyRouteAvailability({ ...route, rewardItemId: "items:/Lotus/Unrelated" })).toBe("unknown");
        }
        for (const name of ["Sentirum", "Nyth"]) {
            const route = routes.find(r => r.rewardAlias.value === name)!;
            expect(route.context.stageLabel).toContain("Advanced Nosam Cutter or Sunpoint Plasma Drill");
            expect(route.prerequisitesDisposition).toBe("partially-known");
        }
    });
    it("rejects a changed source description", () => {
        expect(() => buildOpenWorldMiningRoutes([{ ...resources[0], description: "Location: Plains of Eidolon from Blue Mining Veins" }], catalog)).toThrow();
    });
});
