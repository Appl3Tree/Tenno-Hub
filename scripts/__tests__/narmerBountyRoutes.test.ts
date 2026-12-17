import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { describe, expect, it } from "vitest";
import { buildNarmerBountyRoutes, reconcileNarmerBountyRoutes } from "../lib/narmerBountyRoutes";
import type { OfficialRow } from "../lib/officialDropTables";
import { PR } from "../../src/domain/ids/prereqIds";

const row: OfficialRow = { section: "Cetus Bounty Rewards", sourceId: "data:bounty/cetus/level-50-70-cetus-bounty",
    label: "2X Narmer Isoplast", chance: 0.1273, rotation: "A", stage: "Stage 4 of 5" };

describe("Narmer bounty outcomes", () => {
    it("preserves each quantity, stage and rotation as a distinct published slot", () => {
        const result = buildNarmerBountyRoutes([row, { ...row, label: "3X Narmer Isoplast", chance: 0.0909 },
            { ...row, rotation: "B" }, { ...row, stage: "Final Stage" }]);
        expect(result.routes).toHaveLength(4);
        expect(result.coveredRowIndexes.size).toBe(4);
        expect(new Set(result.routes.map(r => r.id)).size).toBe(4);
        expect(result.routes[0]).toMatchObject({ quantityMin: 2, quantityMax: 2,
            context: { rotation: "A", stageLabel: "Stage 4 of 5", bountyStage: 4 },
            prerequisites: [{ kind: "quest", id: PR.NEW_WAR }], chance: { kind: "known", value: 0.1273 } });
        expect(result.routes.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(result.routes[1]!.quantityMin).toBe(3);
        expect(result.routes[3]!.context.bountyStage).toBeUndefined();
        expect(reconcileNarmerBountyRoutes(result.routes, result.routes).every(r => r.id.startsWith("route:narmer-bounty/"))).toBe(true);
    });
    it("rejects duplicate outcomes and leaves unrelated sources untouched", () => {
        expect(() => buildNarmerBountyRoutes([row, row])).toThrow("Duplicate");
        expect(buildNarmerBountyRoutes([{ ...row, sourceId: "data:bounty/other" }]).routes).toHaveLength(0);
        expect(buildNarmerBountyRoutes([{ ...row, stage: undefined }]).routes).toHaveLength(0);
    });
});