import { describe, expect, it } from "vitest";
import pools from "../data/region-resource-pools.v1.json";
import { buildRegionalResourceRoutes } from "../lib/regionalResourceRoutes";

describe("regional resource pools", () => {
    it("keeps published conditional tables separate and withholds the conflicting Venus table", () => {
        expect(pools.pools).not.toHaveProperty("planet:venus");
        for (const entry of Object.values(pools.pools)) {
            const total = entry.slice(1).reduce<number>((sum, row) => sum + (Array.isArray(row) ? Number(row[3]) : 0), 0);
            expect(Math.abs(100 - total)).toBeLessThan(0.05);
        }
    });
    it("uses exact IDs and per-region ranges without duplicating Salvage", () => {
        const catalog = Object.fromEntries(Object.values(pools.ids).map(path => ["items:/Lotus/Types/" + path, {}]));
        const sources = { "data:node/jupiter/io": {}, "data:node/sedna/hydron": {} };
        const routes = buildRegionalResourceRoutes(catalog, sources);
        expect(routes.some(r => r.rewardItemId.endsWith("/Salvage"))).toBe(false);
        const alloy = routes.find(r => r.sourceId === "data:node/jupiter/io" && r.rewardItemId.endsWith("/AlloyPlate"));
        expect(alloy).toMatchObject({ quantityMin: 50, quantityMax: 150,
            chance: { kind: "conditional", value: 0.1106, trigger: { kind: "unknown" } } });
        const rubedo = routes.find(r => r.sourceId === "data:node/sedna/hydron" && r.rewardItemId.endsWith("/Rubedo"));
        expect(rubedo).toMatchObject({ chance: { kind: "conditional", value: 0.3872 } });
        expect(new Set(routes.map(r => r.id)).size).toBe(routes.length);
    });
});
