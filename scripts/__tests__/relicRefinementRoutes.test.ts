import { buildRelicRefinementFamilies } from "../lib/relicRefinementRoutes";
import { refinementOptionsForFamily } from "../../src/domain/items/relicRefinementInputs";
import { describe, expect, it } from "vitest";
import { buildRelicRefinementRoutes, auditRelicRefinementRoutes, VOID_TRACES_ID } from "../lib/relicRefinementRoutes";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const qualities = ["Intact", "Exceptional", "Flawless", "Radiant"];
const definitions = qualities.map((quality, index) => ({
    name: "Lith A1 " + quality, uniqueName: "/Lotus/Test/Relic" + index,
    rewards: [{ item: { uniqueName: "/Lotus/Test/Reward" } }],
}));
const catalog = Object.fromEntries([...definitions.map(d => ["items:" + d.uniqueName, {}]), [VOID_TRACES_ID, {}]]);
const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));

describe("relic refinement acquisition", () => {
    it("records every upward refinement with the difference in traces", () => {
        const routes = buildRelicRefinementRoutes(bytes(definitions), catalog);
        expect(routes).toHaveLength(6);
        expect(routes.map(r => r.costs[0]!.amount).sort((a, b) => a! - b!)).toEqual([25, 25, 50, 50, 75, 100]);
        for (const route of routes) {
            expect(route.inputs).toHaveLength(1);
            expect(route.costs[0]!.currencyId).toBe(VOID_TRACES_ID);
            expect(route.prerequisites[0]!.id).toBe("segment_void_relic");
            expect(classifyRouteAvailability(route)).toBe("permanent");
        }
        const radiant = "items:/Lotus/Test/Relic3";
        const family = buildRelicRefinementFamilies(routes)[0]!;
        const options = refinementOptionsForFamily(family, radiant);
        expect(options).toHaveLength(3);
        expect(options?.every(option => option.inputs.some(input => input.itemId === VOID_TRACES_ID))).toBe(true);
        expect(() => auditRelicRefinementRoutes(routes, bytes(definitions), catalog)).not.toThrow();
        expect(() => auditRelicRefinementRoutes(routes.slice(1), bytes(definitions), catalog)).toThrow();
    });
    it("omits incomplete or conflicting families and rejects ambiguous identities", () => {
        expect(buildRelicRefinementRoutes(bytes(definitions.slice(1)), catalog)).toHaveLength(0);
        const conflicting = definitions.map((d, i) => i === 1 ? { ...d, rewards: [{ item: { uniqueName: "/Lotus/Test/Other" } }] } : d);
        expect(buildRelicRefinementRoutes(bytes(conflicting), catalog)).toHaveLength(0);
        expect(() => buildRelicRefinementRoutes(bytes([...definitions, definitions[0]]), catalog)).toThrow();
        expect(buildRelicRefinementRoutes(bytes([...definitions, { name: "Vanguard A1 Intact", uniqueName: "/Lotus/Test/Other" }]), catalog)).toHaveLength(6);
    });
});
