import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditIsolationVaultRelicSummaries, reconcileIsolationVaultRelicSummaries } from "../lib/isolationVaultRelicSummaries";

const sourceId = "data:bounty/deimos/level-30-40-isolation-vault";
const path = "/Lotus/Types/Game/Projections/TestRelic";
const itemId = "items:" + path;
const definitions = [{ uniqueName: path, name: "Neo C7 Intact" }];
const original = { id: "local-route:summary", rewardItemId: itemId, sourceId, sourceKind: "mission",
    context: { tableId: "relic-location/" + path, baseRelicId: itemId, refinement: "intact", rotation: "A", variant: "Neo C7 Intact" },
    chance: { kind: "unknown", reason: "Not published" }, availability: "unknown", inputs: [], costs: [], prerequisites: [],
    evidence: [{ source: "alecaframe" }] } as unknown as AcquisitionRoute;
const target = { ...original, id: "route:stage", rewardAlias: { value: "Neo C7 Relic" },
    context: { rotation: "A", stageLabel: "Final Stage" }, chance: { kind: "known", value: .25, semantics: "table-slot" },
    evidence: [{ source: "official" }] } as unknown as AcquisitionRoute;
const rows: OfficialRow[] = [
    { section: "Cambion Drift Bounty Rewards", sourceId, rotation: "A", stage: "Final Stage", label: "Neo C7 Relic", chance: .25 },
    { section: "Cambion Drift Bounty Rewards", sourceId, rotation: "A", stage: "Final Stage", label: "Credits", chance: .75 },
];

describe("Isolation Vault relic summaries", () => {
    it("archives a summary with its published stage and preserves its fingerprint", () => {
        const result = reconcileIsolationVaultRelicSummaries([original, target], rows, definitions, new Set());
        expect(result.routes).toEqual([target]);
        expect(result.entries[0]).toMatchObject({ original, targetIds: [target.id], disposition: "published-stage-projection" });
        expect(() => auditIsolationVaultRelicSummaries(result.entries, result.routes, rows, definitions)).not.toThrow();
        expect(() => auditIsolationVaultRelicSummaries(result.entries, result.routes, rows.map(r => ({ ...r, chance: r.chance / 2 })), definitions)).toThrow();
    });
    it("keeps protected or independently supported routes and records absent projections without inventing rewards", () => {
        expect(reconcileIsolationVaultRelicSummaries([original], rows, definitions, new Set([itemId])).routes).toEqual([original]);
        const independent = { ...original, evidence: [{ source: "official" }] } as AcquisitionRoute;
        expect(reconcileIsolationVaultRelicSummaries([independent], rows, definitions, new Set()).routes).toEqual([independent]);
        const other = rows.map(r => r.label === "Neo C7 Relic" ? { ...r, label: "Neo C12 Relic" } : r);
        expect(reconcileIsolationVaultRelicSummaries([original], other, definitions, new Set()).entries[0])
            .toMatchObject({ targetIds: [], disposition: "absent-from-published-table" });
        expect(() => reconcileIsolationVaultRelicSummaries([original], rows.slice(0, 1), definitions, new Set())).toThrow("Incomplete");
        expect(() => reconcileIsolationVaultRelicSummaries([original], rows, definitions, new Set())).toThrow("Missing or ambiguous");
    });
});
