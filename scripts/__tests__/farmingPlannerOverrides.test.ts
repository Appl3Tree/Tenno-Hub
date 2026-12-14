import { describe, expect, it } from "vitest";
import {
    applyFarmingPlannerOverrides,
    farmingOverrideValueSha256,
    FarmingPlannerOverrideSetSchema,
} from "../lib/farmingPlannerOverrides";

const evidence = {
    source: "maintainer" as const,
    dataset: "scripts/data/farmingPlannerOverrides.example.json",
    recordKey: "fixture-record",
    field: "value",
    confidence: "verified" as const,
};

function patch(overrides: unknown[]) {
    return FarmingPlannerOverrideSetSchema.parse({
        schemaVersion: 1,
        revision: "2026-12-14",
        overrides,
    });
}

function override(input: {
    id: string;
    entity: "item" | "alias" | "recipe" | "source" | "prerequisite" | "route";
    operation: "add" | "remove" | "replace";
    targetKey: string;
    scope: Record<string, string>;
    expectedBeforeSha256?: string;
    value?: unknown;
}) {
    return {
        ...input,
        rationale: "Synthetic test case verifies the versioned override contract.",
        evidence: [evidence],
    };
}

describe("Farming Planner versioned data overrides", () => {
    it("applies scoped add, remove and replace operations across supported entity kinds", () => {
        const originalRecipe = { outputItemId: "item:out", componentIds: ["item:old"] };
        const replacementRecipe = { outputItemId: "item:out", componentIds: ["item:new"] };
        const document = patch([
            override({
                id: "add.item", entity: "item", operation: "add", targetKey: "item:new",
                scope: { catalogId: "item:new" }, value: { catalogId: "item:new", name: "New" },
            }),
            override({
                id: "add.alias", entity: "alias", operation: "add", targetKey: "item:new|New",
                scope: { catalogId: "item:new" }, value: { catalogId: "item:new", alias: "New" },
            }),
            override({
                id: "replace.recipe", entity: "recipe", operation: "replace", targetKey: "recipe:out",
                scope: { outputItemId: "item:out" }, expectedBeforeSha256: farmingOverrideValueSha256(originalRecipe), value: replacementRecipe,
            }),
            override({
                id: "add.source", entity: "source", operation: "add", targetKey: "source:new",
                scope: { sourceId: "source:new" }, value: { sourceId: "source:new", label: "New source" },
            }),
            override({
                id: "remove.prerequisite", entity: "prerequisite", operation: "remove", targetKey: "prereq:old",
                scope: { id: "quest:old" }, expectedBeforeSha256: farmingOverrideValueSha256({ id: "quest:old", kind: "quest" }),
            }),
            override({
                id: "add.route", entity: "route", operation: "add", targetKey: "route:new",
                scope: { rewardItemId: "item:new" }, value: { rewardItemId: "item:new", sourceId: "source:new" },
            }),
        ]);
        const applied = applyFarmingPlannerOverrides({
            item: {},
            alias: {},
            recipe: { "recipe:out": originalRecipe },
            source: {},
            prerequisite: { "prereq:old": { id: "quest:old", kind: "quest" } },
            route: {},
        }, document);

        expect(applied.diagnostics.every((entry) => entry.status === "applied")).toBe(true);
        expect(applied.collections.item?.["item:new"]).toMatchObject({ name: "New" });
        expect(applied.collections.alias?.["item:new|New"]).toMatchObject({ alias: "New" });
        expect(applied.collections.recipe?.["recipe:out"]).toEqual(replacementRecipe);
        expect(applied.collections.source?.["source:new"]).toMatchObject({ label: "New source" });
        expect(applied.collections.prerequisite?.["prereq:old"]).toBeUndefined();
        expect(applied.collections.route?.["route:new"]).toMatchObject({ sourceId: "source:new" });
    });

    it("reports stale records, changed baselines, and scope mismatches without applying them", () => {
        const original = { id: "quest:old", kind: "quest" };
        const document = patch([
            override({
                id: "stale.add", entity: "item", operation: "add", targetKey: "item:exists",
                scope: { catalogId: "item:exists" }, value: { catalogId: "item:exists" },
            }),
            override({
                id: "stale.remove", entity: "prerequisite", operation: "remove", targetKey: "prereq:missing",
                scope: { id: "quest:missing" }, expectedBeforeSha256: farmingOverrideValueSha256(original),
            }),
            override({
                id: "stale.replace", entity: "recipe", operation: "replace", targetKey: "recipe:out",
                scope: { outputItemId: "item:out" }, expectedBeforeSha256: farmingOverrideValueSha256({ outputItemId: "item:old" }),
                value: { outputItemId: "item:out" },
            }),
            override({
                id: "stale.scope", entity: "route", operation: "remove", targetKey: "route:one",
                scope: { rewardItemId: "item:wrong" }, expectedBeforeSha256: farmingOverrideValueSha256({ rewardItemId: "item:right" }),
            }),
        ]);
        const originalRecipe = { outputId: "item:out", componentIds: ["item:original"] };
        const originalRoute = { rewardItemId: "item:right" };
        const result = applyFarmingPlannerOverrides({
            item: { "item:exists": { catalogId: "item:exists" } },
            prerequisite: {},
            recipe: { "recipe:out": originalRecipe },
            route: { "route:one": originalRoute },
        }, document);

        expect(result.diagnostics.map((entry) => entry.status)).toEqual(["stale", "stale", "stale", "stale"]);
        expect(result.collections.recipe?.["recipe:out"]).toEqual(originalRecipe);
        expect(result.collections.route?.["route:one"]).toEqual(originalRoute);
    });

    it("requires rationale, evidence, operation preconditions, and unique override IDs", () => {
        expect(() => FarmingPlannerOverrideSetSchema.parse({
            schemaVersion: 1,
            revision: "2026-12-14",
            overrides: [{
                id: "duplicate",
                entity: "item",
                operation: "add",
                targetKey: "item:new",
                scope: { catalogId: "item:new" },
                value: { catalogId: "item:new" },
                rationale: "Too short.",
                evidence: [],
            }, {
                id: "duplicate",
                entity: "item",
                operation: "add",
                targetKey: "item:new-2",
                scope: { catalogId: "item:new-2" },
                value: { catalogId: "item:new-2" },
                rationale: "Duplicate id with otherwise valid data.",
                evidence: [evidence],
            }],
        })).toThrow();
    });
});
