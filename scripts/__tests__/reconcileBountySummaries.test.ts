import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditBountySummaryCrosswalk, reconcileBountySummaries, type BountySummaryCrosswalk } from "../lib/reconcileBountySummaries";

const sourceId = "data:bounty/solaris/example";
const legacy = { id: "local-route:legacy", rewardItemId: "items:resource", sourceId, sourceKind: "mission",
    rewardAlias: { value: "200X Nano Spores" }, context: { tableId: "json/Misc.json", rotation: "C", isEvent: false },
    quantityMin: 200, quantityMax: 200, chance: { kind: "unknown", reason: "No consistent probability" },
    inputDisposition: "unknown", costsDisposition: "unknown", prerequisitesDisposition: "unknown",
    evidence: [{ source: "alecaframe" }] } as unknown as AcquisitionRoute;
const stage = (n: number, chance: number): AcquisitionRoute => ({ ...legacy, id: `route:stage-${n}`,
    rewardAlias: { ...legacy.rewardAlias, value: "Nano Spores" },
    context: { rotation: "C", bountyStage: n, stageLabel: `Stage ${n}` },
    chance: { kind: "known", value: chance, semantics: "table-slot" }, evidence: [{ source: "official" }] } as AcquisitionRoute);
const row = (n: number, chance: number): OfficialRow => ({ section: "Orb Vallis Bounty Rewards", sourceId,
    label: "200X Nano Spores", rotation: "C", stage: `Stage ${n}`, chance });

describe("bounty summary reconciliation", () => {
    it("keeps published stage rolls and records the superseded summary", () => {
        const stages = [stage(1, .25), stage(2, .15)];
        const crosswalk: BountySummaryCrosswalk[] = [];
        expect(reconcileBountySummaries([legacy, ...stages], [row(1, .25), row(2, .15)], e => crosswalk.push(e))).toEqual(stages);
        expect(() => auditBountySummaryCrosswalk(stages, [row(1, .25), row(2, .15)], crosswalk)).not.toThrow();
        expect(() => auditBountySummaryCrosswalk(stages, [row(1, .25)], crosswalk)).toThrow("Unpublished");
        expect(crosswalk).toEqual([{ summaryId: legacy.id, summaryFingerprint: expect.any(String), rewardItemId: legacy.rewardItemId, sourceId, rotation: "C", quantity: 200,
            stageRouteIds: ["route:stage-1", "route:stage-2"] }]);
    });
    it("retains summaries without matching published quantities, rotations, or probabilities", () => {
        const published = stage(1, .25);
        for (const rows of [[], [{ ...row(1, .25), label: "100X Nano Spores" }],
            [{ ...row(1, .25), rotation: "A" }], [row(1, .5)]]) {
            expect(reconcileBountySummaries([legacy, published], rows)).toContain(legacy);
        }
        expect(reconcileBountySummaries([{ ...legacy, quantityMin: 100, quantityMax: 100 }, published], [row(1, .25)])).toHaveLength(2);
    });
    it("does not remove independently supported or event-specific summaries", () => {
        const independent = { ...legacy, evidence: [{ source: "official" as const }] };
        const event = { ...legacy, context: { ...legacy.context, isEvent: true } };
        for (const summary of [independent, event])
            expect(reconcileBountySummaries([summary, stage(1, .25)], [row(1, .25)])).toContain(summary);
    });
});


describe("Isolation Vault final-stage summaries", () => {
    it("reconciles a published final stage without inventing a numeric stage", () => {
        const id = "data:bounty/deimos/level-30-40-isolation-vault";
        const summary = { ...legacy, sourceId: id };
        const final = { ...stage(1, .25), sourceId: id, context: { rotation: "C", stageLabel: "Final Stage" } };
        const official = { ...row(1, .25), sourceId: id, section: "Cambion Drift Bounty Rewards", stage: "Final Stage" };
        const crosswalk: BountySummaryCrosswalk[] = [];
        expect(reconcileBountySummaries([summary, final], [official], e => crosswalk.push(e))).toEqual([final]);
        expect(() => auditBountySummaryCrosswalk([final], [official], crosswalk)).not.toThrow();
        expect(reconcileBountySummaries([summary, final], [{ ...official, chance: .5 }])).toContain(summary);
        const other = { ...final, sourceId };
        expect(reconcileBountySummaries([{ ...summary, sourceId }, other], [row(1, .25)])).toHaveLength(2);
    });
});
