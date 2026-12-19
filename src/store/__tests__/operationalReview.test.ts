import { describe, expect, it } from "vitest";
import { CANONICAL_SYNDICATES } from "../../components/syndicates/syndicateData";
import { SY } from "../../domain/ids/syndicateIds";
import { spendableStandingRange, validSyndicateRank } from "../../domain/account/standingReconciliation";
import { makeDefaultState, replaceProgressPackState, ProgressPackSchemaV2 } from "../progressPack";
import { PROFILE_SYNDICATES } from "../../domain/syndicates/accountRegistry";
import { normalizeProfileStanding } from "../../domain/account/profileObservations";
import { migrateToUserStateV2 } from "../migrations";
import { buildAlecaFrameReview, countAlecaFrameInventoryChanges, reconcileAlecaFrameInventory } from "../../utils/alecaFrameReconcile";
import type { AlecaFrameInventorySnapshot } from "../../utils/alecaFrameImport";

const key = "items:/Lotus/Types/Items/MiscItems/Example";
const snapshot = { records: [{ catalogId: key, path: "/Lotus/Types/Items/MiscItems/Example", kind: "item", quantity: 2 }],
  rivenRecords: [], unresolvedRecords: [] } as unknown as AlecaFrameInventorySnapshot;
describe("operational review regressions", () => {
  it("preserves event standing through migration and restoration", () => {
    const state = makeDefaultState();
    state.syndicates = [{ id: SY.OPERATIONAL_SUPPLY, name: "Operational Supply", rank: 1, standing: 1000, standingKnown: true, standingSource: "manual" }];
    expect(spendableStandingRange(SY.OPERATIONAL_SUPPLY, 1)).toEqual({ min: 0, max: 2000 });
    expect(migrateToUserStateV2(state)?.syndicates[0].standing).toBe(1000);
    expect(replaceProgressPackState(ProgressPackSchemaV2.parse(state)).syndicates[0].standing).toBe(1000);
  });
  it("treats explicit zero as a local conflict in preview and reconciliation", () => {
    const inventory = { credits: 0, platinum: 0, counts: { [key]: 0 }, quantitySources: { [key]: "manual" as const } };
    const review = buildAlecaFrameReview(snapshot, inventory);
    expect(review.rows[0].isNew).toBe(false);
    expect(review.newCount).toBe(0);
    expect(review.changedCount).toBe(1);
    expect(reconcileAlecaFrameInventory(inventory, snapshot, "keep-local").counts[key]).toBe(0);
  });
});

describe("supported progression models and review decisions", () => {
  it("uses the exported event boundaries without applying conventional faction limits", () => {
    expect(CANONICAL_SYNDICATES.find(row => row.id === SY.OPERATIONAL_SUPPLY)?.maxRank).toBe(3);
    const ranges = [{ min: 0, max: 1000 }, { min: 0, max: 2000 }, { min: 0, max: 3000 }, { min: 0, max: 494000 }];
    ranges.forEach((range, rank) => expect(spendableStandingRange(SY.OPERATIONAL_SUPPLY, rank)).toEqual(range));
    expect(normalizeProfileStanding(SY.OPERATIONAL_SUPPLY, 1, 2000)).toBe(1000);
    expect(normalizeProfileStanding(SY.OPERATIONAL_SUPPLY, 3, 500000)).toBe(494000);
    expect(spendableStandingRange(SY.OPERATIONAL_SUPPLY, 4)).toBeUndefined();
  });
  it("covers every registered standing rank and leaves non-standing models distinct", () => {
    for (const definition of PROFILE_SYNDICATES) {
      if (definition.model === "standing" || definition.model === "event-standing") {
        for (let rank = definition.minRank; rank <= definition.maxRank; rank++) {
          const range = spendableStandingRange(definition.id, rank);
          expect(range, definition.id + ":" + rank).toBeDefined();
          expect(range!.min).toBeLessThanOrEqual(range!.max);
          expect(validSyndicateRank(definition.id, rank)).toBe(true);
        }
      } else if (definition.model === "rankless") {
        expect(spendableStandingRange(definition.id, 0)).toEqual({ min: 0, max: 125000 });
      } else if (definition.id !== SY.NIGHTCAP) {
        expect(spendableStandingRange(definition.id, 0)).toBeUndefined();
      }
    }
    expect(spendableStandingRange(SY.NIGHTCAP, 5)).toEqual({ min: 0, max: 16 });
  });
  it("counts exactly the inventory changes applied in every mode and with individual choices", () => {
    const inventory = { credits: 0, platinum: 0, counts: { [key]: 0 }, quantitySources: { [key]: "manual" as const } };
    const review = buildAlecaFrameReview(snapshot, inventory);
    for (const [mode, keep, expected] of [
      ["keep-local", new Set<string>(), 0], ["merge", new Set([key]), 0],
      ["merge", new Set<string>(), 1], ["overwrite", new Set<string>(), 1],
    ] as const) {
      expect(countAlecaFrameInventoryChanges(review, mode, keep)).toBe(expected);
      const result = reconcileAlecaFrameInventory(inventory, snapshot, mode, keep);
      expect(result.counts[key]).toBe(expected ? 2 : 0);
      expect(result.quantitySources?.[key]).toBe(expected ? "alecaframe" : "manual");
    }
    const imported = reconcileAlecaFrameInventory(inventory, snapshot, "overwrite");
    expect(countAlecaFrameInventoryChanges(buildAlecaFrameReview(snapshot, imported), "merge", new Set())).toBe(0);
  });
  it("adds absent records and records authority changes without losing explicit zero", () => {
    const absent = { credits: 0, platinum: 0, counts: {} };
    expect(countAlecaFrameInventoryChanges(buildAlecaFrameReview(snapshot, absent), "keep-local", new Set())).toBe(1);
    const same = { credits: 0, platinum: 0, counts: { [key]: 2 }, quantitySources: { [key]: "manual" as const } };
    expect(countAlecaFrameInventoryChanges(buildAlecaFrameReview(snapshot, same), "merge", new Set())).toBe(1);
    expect(reconcileAlecaFrameInventory(same, snapshot, "merge").quantitySources?.[key]).toBe("alecaframe");
  });
});
