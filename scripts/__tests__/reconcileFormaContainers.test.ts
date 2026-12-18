import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildSalvageJunctionTaskRoute } from "../lib/salvageJunctionTaskRoute";
import { FORMA_ID } from "../lib/reconcileFormaMarket";
import { LUA_FORMA_SOURCE, normalizeFormaContainerRows, reconcileFormaContainers } from "../lib/reconcileFormaContainers";
import type { OfficialRow } from "../lib/officialDropTables";

const slugs = ["rare-orokin-storage-container", "reinforced-orokin-storage-container", "molted-cask", "ancient-molted-cask"];
const routes = slugs.map((slug) => ({ ...buildSalvageJunctionTaskRoute(), id: "test:" + slug,
    rewardItemId: FORMA_ID, sourceId: "data:resourcebyavatar/" + slug, sourceKind: "enemy" as const,
    context: { tableId: slug }, quantityMin: null, quantityMax: null, inputs: [], costs: [], evidence: [
        { source: "official" as const, dataset: "Test", confidence: "verified" as const }] }));
const official: OfficialRow[] = slugs.flatMap((slug, index) => (index === 0 ? [[0.5, 0.25], [1, 1]] : [[1, 1]])
    .map(([chance, trigger]) => ({ section: "Resource Drops by Source", sourceId: "data:resourcebyavatar/" + slug,
        label: "Forma", chance: chance!, trigger: trigger! })));

describe("Forma container variants", () => {
    it("separates the guaranteed container from the Lua puzzle roll", () => {
        const result = reconcileFormaContainers(routes, official, "test");
        expect(result).toHaveLength(5);
        expect(result[0]?.chance).toEqual({ kind: "known", value: 1, semantics: "guaranteed" });
        const puzzle = result.find(r => r.sourceId === LUA_FORMA_SOURCE);
        expect(puzzle?.chance).toMatchObject({ kind: "conditional", value: 0.5, trigger: { value: 0.25 } });
        expect(puzzle?.prerequisites).toEqual([{ kind: "quest", id: "quest_the_second_dream" }]);
        expect(result.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(result[2]?.prerequisites).toEqual([{ kind: "quest", id: "quest_angels_of_the_zariman" }]);
    });
    it("marks both rare-container rows as separately reconciled", () => {
        const normalized = normalizeFormaContainerRows(official);
        expect(normalized.filter(r => r.handledCurated)).toHaveLength(2);
        expect(() => normalizeFormaContainerRows(official.slice(1))).toThrow();
    });
    it("rejects changed official rows or missing routes", () => {
        expect(() => reconcileFormaContainers(routes, official.slice(1), "test")).toThrow();
        expect(() => reconcileFormaContainers(routes.slice(1), official, "test")).toThrow();
    });
});
