import { describe, expect, it } from "vitest";
import { buildPeritaThumperRoutes } from "../lib/peritaThumperRoutes";
import { LASHALI_ID } from "../lib/catulastAyaRoutes";
import { PERITA_GARNET_PRECEDING_NODES } from "../../src/domain/catalog/starChart/peritaAccess";
import { deriveCompletedMap } from "../../src/domain/logic/syndicatePrereqs";
import { evaluateFarmingRouteAccess } from "../../src/domain/logic/sourcePrerequisiteAccess";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

describe("Perita Garnet rewards", () => {
    it("preserves normal and Steel Path quantities and documented access gates", () => {
        const routes = buildPeritaThumperRoutes({ [LASHALI_ID]: {} });
        expect(routes.map(r => r.quantityMin)).toEqual([5, 10]);
        expect(routes.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        const normal = routes[0]!;
        const nodes = Object.fromEntries(PERITA_GARNET_PRECEDING_NODES.map(id => [id, true]));
        const completed = deriveCompletedMap({ quest_tau: true }, [], null, nodes);
        const tracked = new Set(["quest_tau", ...PERITA_GARNET_PRECEDING_NODES]);
        const access = [{ sourceId: normal.sourceId, availability: "permanent" as const,
            prerequisitesDisposition: normal.prerequisitesDisposition, prerequisites: normal.prerequisites }];
        expect(evaluateFarmingRouteAccess([], access, completed, tracked).state).toBe("available");
        const incomplete = { ...completed, [PERITA_GARNET_PRECEDING_NODES[4]]: false };
        expect(evaluateFarmingRouteAccess([], access, incomplete, tracked).state).toBe("progression-locked");
        expect(routes[1]!.prerequisitesDisposition).toBe("partially-known");
    });
});
