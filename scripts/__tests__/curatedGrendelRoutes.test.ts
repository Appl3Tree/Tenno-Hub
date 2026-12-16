import { describe, expect, it } from "vitest";
import { buildCuratedGrendelRoutes } from "../lib/curatedGrendelRoutes";

describe("Grendel locator routes", () => {
    it("requires exact locator identities and awards blueprints through the matching missions", () => {
        const records: Record<string, { path: string; displayName: string }> = {};
        for (const [key, part, bp] of [["A", "Chassis", "Chassis"], ["B", "Neuroptics", "Helmet"], ["C", "Systems", "Systems"]]) {
            const path = `/Lotus/Types/Keys/GrendelKey${key}`;
            records[`items:${path}`] = { path, displayName: `Grendel ${part} Locator` };
            const blueprint = `/Lotus/Types/Recipes/WarframeRecipes/Grendel${bp}Blueprint`;
            records[`items:${blueprint}`] = { path: blueprint, displayName: `${part} Blueprint` };
        }
        const routes = buildCuratedGrendelRoutes(records);
        expect(routes).toHaveLength(6);
        const missions = routes.filter((r) => r.sourceKind === "mission");
        expect(missions.map((r) => r.sourceId)).toEqual(["data:grendel/icefields-of-riddah", "data:grendel/archaeo-freighter", "data:grendel/mines-of-karishh"]);
        expect(missions.every((r) => r.inputs.length === 1 && r.rewardItemId.endsWith("Blueprint"))).toBe(true);
        expect(routes.filter((r) => r.sourceKind === "vendor").every((r) => r.costs[0]?.amount === 25)).toBe(true);
        delete records["items:/Lotus/Types/Keys/GrendelKeyA"];
        expect(buildCuratedGrendelRoutes(records)).toHaveLength(4);
    });
});
