import { describe, expect, it } from "vitest";
import { inheritFarmingSourcePrerequisites, sourcePrerequisiteGate } from "../lib/inheritFarmingSourcePrerequisites";

describe("source access inheritance", () => {
    it("adds source gates without claiming that an incomplete route is complete", () => {
        expect(inheritFarmingSourcePrerequisites({ prerequisitesDisposition: "unknown", prerequisites: [] },
            { prereqIds: ["quest_example", "mastery_rank_5"] })).toEqual({
            prerequisitesDisposition: "partially-known",
            prerequisites: [{ kind: "mastery", id: "mastery_rank_5", minimum: 5 }, { kind: "quest", id: "quest_example" }],
        });
    });
    it("keeps route specific gates and deduplicates shared gates", () => {
        const route = { prerequisitesDisposition: "known" as const, prerequisites: [{ kind: "quest" as const, id: "quest_a" }] };
        expect(inheritFarmingSourcePrerequisites(route, { prereqIds: ["quest_a", "quest_b"] })).toEqual({
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_a" }, { kind: "quest", id: "quest_b" }],
        });
        expect(route.prerequisites).toHaveLength(1);
    });
    it("does not infer gates or completeness when source metadata is absent", () => {
        expect(inheritFarmingSourcePrerequisites({ prerequisitesDisposition: "unknown", prerequisites: [] }))
            .toEqual({ prerequisitesDisposition: "unknown", prerequisites: [] });
        expect(sourcePrerequisiteGate("untracked_access")).toEqual({ kind: "other", id: "untracked_access" });
    });
});
