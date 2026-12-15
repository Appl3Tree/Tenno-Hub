import { describe, expect, it } from "vitest";
import snapshot from "../data/wiki-circuit-rewards.v1.json";
import { buildWikiCircuitRoutes, parseWikiCircuitRewards } from "../lib/wikiCircuitRewards";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

describe("verified Wiki Circuit rewards", () => {
    it("rejects missing or incomplete tables", () => {
        expect(() => parseWikiCircuitRewards("", 1)).toThrow();
        expect(() => parseWikiCircuitRewards("|+The Steel Path Incarnon Genesis Reward Rotation\n|}", 1)).toThrow();
    });
    it("resolves adapter identities without matching blueprint records", () => {
        const routes = buildWikiCircuitRoutes({ schemaVersion: 1, revision: 1, rewards: [{ name: "Test Incarnon Genesis", week: 2 }] }, [
            { catalogId: "items:/Lotus/Types/Items/MiscItems/IncarnonAdapters/Melee/Test", displayName: "Test Incarnon Genesis" },
            { catalogId: "items:/Lotus/Types/Items/MiscItems/IncarnonAdapters/UnlockerBlueprints/Test", displayName: "Test Incarnon Genesis" },
        ]);
        expect(routes.unresolved).toEqual([]);
        expect(routes.routes).toHaveLength(2);
        expect(routes.routes[0]?.context.rotation).toBe("Week 2");
        expect(classifyRouteAvailability(routes.routes[0]!)).toBe("rotational");
        expect(routes.routes[1]?.costs).toEqual([{ currencyId: "currency:platinum", amount: 120 }]);
        expect(classifyRouteAvailability(routes.routes[1]!)).toBe("rotational");
    });
    it("retains the pinned table's unique reward names and week numbers", () => {
        expect(snapshot.rewards.length).toBeGreaterThanOrEqual(45);
        expect(new Set(snapshot.rewards.map((r) => r.name)).size).toBe(snapshot.rewards.length);
        expect(snapshot.rewards.every((r) => r.week > 0)).toBe(true);
    });
});
