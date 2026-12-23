import { describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import { buildCatalogSharedRequirementPlan } from "../../src/domain/logic/sharedRequirementCatalog";
import { CURATED_SOURCES } from "../../src/catalog/sources/curatedSources";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditDeimosSurfaceResources, buildDeimosSurfaceResourceReviews, buildDeimosSurfaceResourceRoutes,
    DEIMOS_SURFACE_RESOURCES } from "../lib/deimosSurfaceResources";

describe("Deimos surface resources", () => {
    const catalog = Object.fromEntries(DEIMOS_SURFACE_RESOURCES.map(r => [r.id, {}]));
    it("keeps each breakable and the shared container as distinct sources", () => {
        const routes = buildDeimosSurfaceResourceRoutes(catalog);
        expect(routes).toHaveLength(6);
        auditDeimosSurfaceResources(routes);
        for (const resource of DEIMOS_SURFACE_RESOURCES) {
            const matches = routes.filter(r => r.rewardItemId === resource.id);
            expect(matches.map(r => r.sourceId)).toEqual([resource.source, "data:container/deimos/cambion-drift"]);
            for (const route of matches) {
                expect(CURATED_SOURCES.find(s => s.id === route.sourceId)?.prereqIds).toEqual([PR.HUB_NECRALISK]);
                expect(route).toMatchObject({ quantityMin: null, quantityMax: null, chance: { kind: "unknown", reasonCode: "unresolved" },
                    prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] });
                expect(route.evidence.some(e => e.sourceUrl === "https://wiki.warframe.com/w/Cambion_Drift?oldid=2825349")).toBe(true);
                expect(route.evidence.some(e => e.sourceUrl === "https://warframe.fandom.com/wiki/Cambion_Drift?oldid=2641832")).toBe(true);
                expect(classifyRouteAvailability(route)).toBe("permanent");
                expect(classifyRouteAvailability({ ...route, rewardItemId: "items:/Lotus/Unrelated" })).toBe("unknown");
            }
        }
        expect(buildDeimosSurfaceResourceReviews(routes)).toHaveLength(6);
        expect(() => auditDeimosSurfaceResources(routes.slice(1))).toThrow();
    });
    it("uses generated availability and progression in the shared planner", () => {
        for (const resource of DEIMOS_SURFACE_RESOURCES) {
            const plan = (completedPrereqs: Record<string, boolean>) => buildCatalogSharedRequirementPlan({
                goals: [{ id: "g", type: "item", catalogId: resource.id, qty: 1, isActive: true }],
                inventory: {}, completedPrereqs, spoilerProtection: false,
            }).goals[0]!.root;
            expect(plan({}).action).toBe("blocked");
            const unlocked = plan({ [PR.HUB_NECRALISK]: true, [PR.HEART_OF_DEIMOS]: true });
            expect(unlocked.action).toBe("acquire");
            expect(unlocked.sources).toEqual(expect.arrayContaining([
                expect.objectContaining({ sourceId: resource.source, state: "available", availability: "permanent" }),
                expect.objectContaining({ sourceId: "data:container/deimos/cambion-drift", state: "available", availability: "permanent" }),
            ]));
        }
    });
    it("does not invent missing catalog identities", () => {
        expect(buildDeimosSurfaceResourceRoutes({})).toEqual([]);
    });
});
