import { describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import { buildCatalogSharedRequirementPlan } from "../../src/domain/logic/sharedRequirementCatalog";
import { CURATED_SOURCES } from "../../src/catalog/sources/curatedSources";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditDeimosSurfaceResources, buildDeimosSurfaceResourceReviews, buildDeimosSurfaceResourceRoutes,
    DEIMOS_SURFACE_RESOURCES } from "../lib/deimosSurfaceResources";

describe("Deimos surface resources", () => {
    const catalog = Object.fromEntries(DEIMOS_SURFACE_RESOURCES.map(r => [r.id, {}]));
    it.each([
        ["Ganglion", "Break a Haptic Frond", "Ganglion?oldid=2805285"],
        ["Lucent Teroglobe", "Break a Vitrific Outcrop", "Lucent_Teroglobe?oldid=2711767"],
        ["Pustulite", "Break a Gravid Blastema", "Pustulite?oldid=2711766"],
    ])("publishes one scoped Cambion Drift pickup for %s", (name, stageLabel, article) => {
        const routes = buildDeimosSurfaceResourceRoutes(catalog);
        auditDeimosSurfaceResources(routes);
        const matches = routes.filter(r => r.rewardAlias.value === name);
        expect(matches).toEqual([expect.objectContaining({ sourceId: "data:container/deimos/cambion-drift", sourceKind: "other",
            context: { locationLabel: "Cambion Drift, Deimos", stageLabel },
            quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: expect.any(String), reasonCode: "not-published" },
            prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
            evidence: expect.arrayContaining([expect.objectContaining({ sourceUrl: `https://wiki.warframe.com/w/${article}`, locator: `${name}#Lead` })]),
        })]);
        const [route] = matches;
        expect(CURATED_SOURCES.find(s => s.id === route!.sourceId)?.prereqIds).toEqual([PR.HEART_OF_DEIMOS]);
        expect(classifyRouteAvailability(route!)).toBe("permanent");
        expect(classifyRouteAvailability({ ...route!, rewardItemId: "items:/Lotus/Unrelated" })).toBe("unknown");
        expect(buildDeimosSurfaceResourceReviews(routes).filter(review => review.itemId === route!.rewardItemId).map(review => review.routeIds)).toEqual([[route!.id]]);
        expect(() => auditDeimosSurfaceResources(routes.filter(r => r !== route))).toThrow(/Incomplete Deimos surface resources/);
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
                expect.objectContaining({ sourceId: "data:container/deimos/cambion-drift", state: "available", availability: "permanent" }),
            ]));
        }
    });
    it("does not invent missing catalog identities", () => {
        expect(buildDeimosSurfaceResourceRoutes({})).toEqual([]);
    });
});
