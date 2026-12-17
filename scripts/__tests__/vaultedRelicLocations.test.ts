import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditVaultedRelicLocations, reconcileVaultedRelicLocations } from "../lib/reconcileVaultedRelicLocations";

const route = { id: "local-route:old", rewardItemId: "items:/relic", sourceId: "data:node/test",
    sourceKind: "mission", context: { tableId: "relic-location//relic", baseRelicId: "items:/relic",
        refinement: "intact", variant: "Lith A1 Intact" }, chance: { kind: "unknown", reason: "Legacy" },
    availability: "unknown", evidence: [{ source: "alecaframe", dataset: "json/Relics.json", confidence: "verified" }]
} as AcquisitionRoute;
const definitions = [{ uniqueName: "/relic", name: "Lith A1 Intact" }];
const vault = { sha256: "a".repeat(64), source: "https://wiki.warframe.com/w/Module:Void/data", vaulted: ["lith a1"] };
const row: OfficialRow = { section: "Missions", sourceId: "data:node/test", label: "Lith A1 Relic", chance: 0.1 };

describe("vaulted relic location crosswalk", () => {
    it("records the legacy evidence without removing opening or vendor routes", () => {
        const opening = { ...route, id: "opening", sourceKind: "relic" } as AcquisitionRoute;
        const result = reconcileVaultedRelicLocations([route, opening], [], definitions, vault, new Set());
        expect(result.routes).toEqual([opening]);
        expect(result.entries).toHaveLength(1);
        expect(result.entries[0]).toMatchObject({ originalId: route.id, itemId: route.rewardItemId, originalEvidence: route.evidence });
        expect(() => auditVaultedRelicLocations(result.entries, result.routes, [], definitions, vault)).not.toThrow();
        expect(() => auditVaultedRelicLocations(result.entries, [route], [], definitions, vault)).toThrow();
    });
    it("preserves current official rewards, protected items and mismatched identities", () => {
        expect(reconcileVaultedRelicLocations([route], [row], definitions, vault, new Set()).routes).toEqual([route]);
        expect(reconcileVaultedRelicLocations([route], [], definitions, vault, new Set([route.rewardItemId])).routes).toEqual([route]);
        expect(reconcileVaultedRelicLocations([route], [], [{ uniqueName: "/relic", name: "Lith A2 Intact" }], vault, new Set()).routes).toEqual([route]);
        expect(reconcileVaultedRelicLocations([route], [], definitions, { ...vault, vaulted: [] }, new Set()).routes).toEqual([route]);
    });
    it("rejects stale crosswalk evidence when a relic returns to mission tables", () => {
        const result = reconcileVaultedRelicLocations([route], [], definitions, vault, new Set());
        expect(() => auditVaultedRelicLocations(result.entries, [], [row], definitions, vault)).toThrow();
    });
});
