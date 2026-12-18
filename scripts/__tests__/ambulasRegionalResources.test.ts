import { describe, expect, it } from "vitest";
import { auditAmbulasRegionalResources, buildAmbulasRegionalResources } from "../lib/ambulasRegionalResources";
import pools from "../data/region-resource-pools.v1.json";
import type { OfficialRow } from "../lib/officialDropTables";

const sourceId = "data:resourcebyavatar/ambulas";
const rows: OfficialRow[] = [
    { section: "Resource Drops by Source", sourceId, label: "Region Resource", chance: .9742, trigger: .5 },
    { section: "Resource Drops by Source", sourceId, label: "Orokin Cell", chance: .0258, trigger: .5 },
];
const catalog = Object.fromEntries(Object.values(pools.ids).map(path => ["items:/Lotus/Types/" + path, {}]));

describe("Ambulas regional resources", () => {
    it("uses the Pluto pool with the outer roll and excludes Hades", () => {
        const routes = buildAmbulasRegionalResources(rows, catalog);
        expect(routes).toHaveLength(5);
        expect(routes.every(r => r.context.locationLabel === "Pluto" && !r.context.nodeId
            && r.context.stageLabel?.includes("Hades does not drop")
            && r.prerequisites.some(p => p.id === "junction_neptune_pluto"))).toBe(true);
        const alloy = routes.find(r => r.rewardItemId.endsWith("/AlloyPlate"));
        expect(alloy?.chance.kind === "conditional" && alloy.chance.value).toBeCloseTo(.9742 * .1106);
        expect(alloy?.chance.kind === "conditional" && alloy.chance.trigger).toEqual({ kind: "known", value: .5, semantics: "independent-roll" });
        expect(() => auditAmbulasRegionalResources(routes, rows, catalog)).not.toThrow();
    });
    it("rejects changed tables and missing identities", () => {
        expect(() => buildAmbulasRegionalResources(rows.slice(1), catalog)).toThrow("Review");
        expect(() => buildAmbulasRegionalResources(rows, {})).toThrow("Missing Pluto resource");
    });
});
