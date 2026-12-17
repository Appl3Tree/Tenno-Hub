import { describe, expect, it } from "vitest";
import { combineVerifiedMissionSlots, type OfficialRow } from "../lib/officialDropTables";

const row = (label: string, chance: number, extra: Partial<OfficialRow> = {}): OfficialRow => ({
    section: "Missions", sourceId: "data:node/void/mot", gameMode: "Survival", rotation: "C",
    isEvent: false, label, chance, ...extra,
});

describe("published mission reward slots", () => {
    it("combines repeated slots in a complete rotation without losing their original chances", () => {
        const input = [row("Axi A25 Relic", 0.0948), row("Axi A25 Relic", 0.0025), row("Aya", 0.9027)];
        const result = combineVerifiedMissionSlots(input);
        expect(result[0]?.chance).toBeCloseTo(0.0973);
        expect(result[1]?.combinedSlotChances).toEqual([0.0948, 0.0025]);
        expect(input[0]?.chance).toBe(0.0948);
    });
    it("counts equal slots but does not combine incomplete or different rotations", () => {
        const complete = [row("Item", 0.25), row("Item", 0.25), row("Other", 0.5)];
        expect(combineVerifiedMissionSlots(complete)[0]?.chance).toBe(0.5);
        const incomplete = [row("Item", 0.25), row("Item", 0.25, { rotation: "B" })];
        expect(combineVerifiedMissionSlots(incomplete)).toEqual(incomplete);
    });
    it("leaves currency and triggered source tables to their own reconciliation", () => {
        const input = [row("100 Endo", 0.25), row("100 Endo", 0.25), row("Item", 0.5),
            row("Item", 0.5, { trigger: 0.1 })];
        expect(combineVerifiedMissionSlots(input)).toEqual(input);
    });
});
