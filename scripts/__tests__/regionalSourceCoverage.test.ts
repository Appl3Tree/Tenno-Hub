import { describe, expect, it } from "vitest";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { isRegionalResourceMission, regionalResourceSourceId } from "../lib/regionResourceMission";
import { buildSalvageRegionalRoutes, SALVAGE_ID } from "../lib/salvageRoutes";
import { buildRegionalResourceRoutes } from "../lib/regionalResourceRoutes";
import pools from "../data/region-resource-pools.v1.json";

describe("regional pickup source coverage", () => {
    it("registers current unique ground nodes even without mission reward tables", () => {
        const nodes = STAR_CHART_NODES.filter(n => isRegionalResourceMission(n) && n.sourceUniqueName && !/[()]/.test(n.name));
        const counts = new Map<string, number>();
        for (const node of STAR_CHART_NODES) if (node.sourceUniqueName)
            counts.set(node.sourceUniqueName, (counts.get(node.sourceUniqueName) ?? 0) + 1);
        for (const node of nodes.filter(n => counts.get(n.sourceUniqueName!) === 1))
            expect(SOURCE_INDEX_BASE[regionalResourceSourceId(node)], node.id).toBeDefined();
        expect(SOURCE_INDEX_BASE["data:node/mars/ares"]?.label).toBe("Mars - Ares (Sabotage)");
        expect(SOURCE_INDEX_BASE["data:node/kuva-fortress/koro"]?.label).toBe("Kuva Fortress - Koro (Assault)");
        expect(SOURCE_INDEX_BASE["data:node/sedna/charybdis"]).toBeDefined();
        expect(SOURCE_INDEX_BASE["data:node/venus/orvin-haarc-(caches)"]).toBeUndefined();
    });
    it("uses the physical node for cache views and preserves verified mission types", () => {
        const get = (id: string) => {
            const node = STAR_CHART_NODES.find(n => n.sourceUniqueName === id);
            if (!node) throw new Error("Missing " + id);
            return node;
        };
        expect(get("SolNode65")).toMatchObject({ name: "Gradivus", missionType: "Sabotage", faction: "Corpus" });
        expect(regionalResourceSourceId(get("SolNode65"))).toBe("data:node/mars/gradivus");
        expect(get("SolNode11").faction).toBe("Grineer");
        expect(get("SolNode189").missionType).toBe("Rescue");
        expect(get("SolNode741").missionType).toBe("Assault");
        expect(isRegionalResourceMission(get("SolNode741"))).toBe(true);
    });
    it("adds conditional pickups on previously omitted nodes", () => {
        const salvage = buildSalvageRegionalRoutes({ [SALVAGE_ID]: {} }, SOURCE_INDEX_BASE);
        for (const id of ["data:node/mars/gradivus", "data:node/jupiter/adrastea", "data:node/sedna/rusalka", "data:node/mars/ares", "data:node/mars/tharsis", "data:node/mars/vallis",
            "data:node/jupiter/carme", "data:node/jupiter/thebe", "data:node/sedna/charybdis",
            "data:node/sedna/marid", "data:node/kuva-fortress/koro", "data:node/kuva-fortress/rotuma"]) {
            const matches = salvage.filter(r => r.sourceId === id);
            expect(matches, id).toHaveLength(1);
            expect(matches[0]).toMatchObject({ quantityMin: 75, quantityMax: 150,
                chance: { kind: "conditional", trigger: { kind: "unknown" } } });
        }
        const catalog = Object.fromEntries(Object.values(pools.ids).map(p => ["items:/Lotus/Types/" + p, {}]));
        const routes = buildRegionalResourceRoutes(catalog, SOURCE_INDEX_BASE);
        expect(routes.find(r => r.sourceId === "data:node/jupiter/carme" && r.rewardItemId.endsWith("/AlloyPlate")))
            .toMatchObject({ quantityMin: 50, quantityMax: 150, chance: { kind: "conditional", value: 0.1106 } });
    });
});
