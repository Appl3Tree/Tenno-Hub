import { describe, expect, it } from "vitest";
import pools from "../data/region-resource-pools.v1.json";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildRegionalBossResourceRoutes as buildBossRoutes } from "../lib/regionalBossResourceRoutes";
import { routeSemanticMatchKey } from "../lib/normalizedAcquisitionRoutes";
import type { OfficialRow } from "../lib/officialDropTables";

const catalog = Object.fromEntries(Object.values(pools.ids).map(path => ["items:/Lotus/Types/" + path, {}]));
const row: OfficialRow = { section: "Resource Drops by Source", sourceId: "data:resourcebyavatar/the-sergeant",
    label: "Region Resource", trigger: 1, chance: 0.9742 };

function buildRegionalBossResourceRoutes(rows: OfficialRow[], records: Readonly<Record<string, unknown>>) {
    const pairs = [...new Set(rows.map(row => row.sourceId))].flatMap(sourceId => [
        ...rows.filter(row => row.sourceId === sourceId),
        { ...row, sourceId, label: "Orokin Cell", chance: 0.0258 },
    ]);
    return buildBossRoutes(pairs, records);
}

describe("documented boss regional resource drops", () => {
    it("joins the fixed assassination region and preserves the conditional source chance", () => {
        const result = buildRegionalBossResourceRoutes([row, row], catalog);
        expect(result.coveredRowIndexes.size).toBe(3);
        expect(result.routes).toHaveLength(5);
        const morphics = result.routes.find(r => r.rewardItemId.endsWith("/Morphic"));
        expect(morphics).toMatchObject({ sourceKind: "enemy", quantityMin: 1, quantityMax: 1,
            context: { nodeId: "data:node/phobos/iliad", enemyId: row.sourceId },
            chance: { kind: "conditional", trigger: { kind: "known", value: 1 } } });
        expect(morphics?.chance.kind === "conditional" && morphics.chance.value).toBeCloseTo(0.9742 * 0.0201);
    });
    it("keeps the two assassination regions of each dual boss distinct", () => {
        const result = buildRegionalBossResourceRoutes([
            { ...row, sourceId: "data:resourcebyavatar/lt-lech-kril" },
            { ...row, sourceId: "data:resourcebyavatar/captain-vor" },
        ], catalog);
        expect(new Set(result.routes.map(r => r.context.nodeId))).toEqual(new Set([
            "data:node/mars/war", "data:node/ceres/exta", "data:node/mercury/tolstoj",
        ]));
        expect(new Set(result.routes.filter(r => r.sourceId.endsWith("lt-lech-kril")).map(r => r.context.nodeId)).size).toBe(2);
    });
    it("records Kela entry threshold and net completion cost separately", () => {
        const result = buildRegionalBossResourceRoutes([{ ...row, sourceId: "data:resourcebyavatar/kela-de-thaym" }], catalog);
        expect(result.routes.length).toBeGreaterThan(0);
        for (const route of result.routes) {
            expect(route.costs).toEqual([]);
            expect(route.inputs).toEqual([{ itemId: "items:/Lotus/Types/Items/MiscItems/KelaArenaToken", count: 12 }]);
            expect(route.inputDisposition).toBe("known");
            expect(route.prerequisites).toContainEqual({
                kind: "item-balance",
                id: "items:/Lotus/Types/Items/MiscItems/KelaArenaToken",
                minimum: 25,
            });
            expect(route.context.stageLabel).toContain("13 retained");
        }
    });
    it("exposes verified boss routes to shared availability consumers", () => {
        const route = buildRegionalBossResourceRoutes([{ ...row, sourceId: "data:resourcebyavatar/janus-captain-vor" }], catalog).routes[0]!;
        expect(classifyRouteAvailability(route)).toBe("permanent");
        expect(classifyRouteAvailability({ ...route, evidence: [] })).toBe("unknown");
        expect(classifyRouteAvailability({ ...route, availability: "retired" })).toBe("retired");
    });
    it.each([
        ["lt-lech-kril", "data:node/ceres/exta", "5aa868a1fe7f23f2c415ff71", .0201],
        ["captain-vor", "data:node/ceres/exta", "f2c4fa95e4bdd3937d7eb2c3", .0201],
        ["general-sargas-ruk", "data:node/saturn/tethys", "aa5b8c7ae64d74389eb54156", .0201],
        ["lephantis", "data:node/deimos/magnacidium", "90cff5e564c25d257bd3338e", .01],
    ] as const)("ships separate exact slots for %s at the same encounter", (enemy, nodeId, baseId, regionSlot) => {
        const sourceId = `data:resourcebyavatar/${enemy}`;
        const { routes } = buildRegionalBossResourceRoutes([{ ...row, sourceId }], catalog);
        const cells = routes.filter(r => r.rewardItemId.endsWith("/OrokinCell") && r.context.nodeId === nodeId);
        const [direct, region] = cells;
        expect(cells).toHaveLength(2);
        const id = `route:regional-boss-resource/${baseId}`;
        expect(direct).toMatchObject({ id, quantityMin: 1, quantityMax: 1, context: { nodeId, variant: "Direct Orokin Cell slot" },
            chance: { kind: "conditional", value: .0258, trigger: { kind: "known", value: 1 } } });
        expect(region).toMatchObject({ id: `${id}/regional`, quantityMin: 1, quantityMax: 1,
            context: { nodeId, variant: "Regional Orokin Cell slot", tableId: direct!.context.tableId },
            chance: { kind: "conditional", trigger: { kind: "known", value: 1 } } });
        expect(region?.chance.kind === "conditional" && region.chance.value).toBeCloseTo(.9742 * regionSlot, 12);
        expect(routeSemanticMatchKey(direct!)).not.toBe(routeSemanticMatchKey(region!));
    });
    it("rejects partial or repeated source tables for the two-slot Cell cases", () => {
        const lephantis = { ...row, sourceId: "data:resourcebyavatar/lephantis" };
        const direct = { ...lephantis, label: "Orokin Cell", chance: .0258 };
        expect(() => buildBossRoutes([lephantis, row, direct], catalog)).toThrow("Review the complete boss resource table");
        expect(() => buildBossRoutes([lephantis, direct, lephantis, direct], catalog)).toThrow("Review the complete boss resource table");
    });
    it("preserves the hardmode gate for Janus Vor", () => {
        const result = buildRegionalBossResourceRoutes([{ ...row, sourceId: "data:resourcebyavatar/janus-captain-vor" }], catalog);
        expect(result.routes.length).toBeGreaterThan(0);
        expect(result.routes.every(r => r.context.difficulty === "Steel Path"
            && r.prerequisites.some(p => p.kind === "steel-path"))).toBe(true);
    });
    it("leaves unverified sources open and rejects changed source tables", () => {
        expect(buildRegionalBossResourceRoutes([{ ...row, sourceId: "data:resourcebyavatar/other" }], catalog).routes).toHaveLength(0);
        expect(() => buildRegionalBossResourceRoutes([{ ...row, chance: 0.5 }], catalog)).toThrow("Review changed");
    });
});
