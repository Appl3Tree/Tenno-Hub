import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../../src/domain/items/routeAvailabilityClassification";
import { reconcileMilestone6Routes } from "../reconcileMilestone6";

function route(overrides: Partial<AcquisitionRoute>): AcquisitionRoute {
    return {
        id: "route:000000000000000000000001",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/ArgonCrystal",
        sourceId: "data:bounty/cetus/level-5-15-cetus-bounty",
        sourceKind: "mission",
        rewardAlias: {
            value: "Argon Crystal", scope: "exact-source", sourceDataset: "test", rationale: "test",
            evidence: { source: "wfcd", dataset: "test", confidence: "verified" },
        },
        context: { bountyTier: "Level 5 - 15 Cetus Bounty", stageLabel: "Stage 1", rotation: "A" },
        quantityMin: null,
        quantityMax: null,
        chance: { kind: "known", value: 0.25, semantics: "table-slot" },
        inputDisposition: "unknown",
        inputs: [],
        costsDisposition: "unknown",
        costs: [],
        prerequisitesDisposition: "unknown",
        prerequisites: [],
        availability: "unknown",
        evidence: [{ source: "official", dataset: "Digital Extremes published drop tables", confidence: "verified" }],
        ...overrides,
    };
}

describe("reconcileMilestone6Routes", () => {
    it("normalizes only empty input/cost metadata and marks allowlisted DE bounties available", () => {
        const result = reconcileMilestone6Routes([route({})], []);
        expect(result[0]).toMatchObject({
            inputDisposition: "none", costsDisposition: "none", availability: "available",
            quantityMin: null, quantityMax: null,
        });
        expect(classifyRouteAvailability(result[0]!)).toBe("permanent");
    });

    it("does not convert event bounties or rotating sources into permanent routes", () => {
        const rows = [
            route({ sourceId: "data:bounty/cetus/level-15-25-plague-star" }),
            route({ sourceId: "data:bounty/cetus/level-15-25-ghoul-bounty" }),
            route({ sourceId: "data:bounty/solaris/level-40-60-profittaker-phase-1" }),
            route({ sourceId: "data:transient/arbitrations" }),
        ];
        const result = reconcileMilestone6Routes(rows, []);
        expect(result.every((row) => row.availability === "unknown")).toBe(true);
        expect(result.every((row) => classifyRouteAvailability(row) !== "permanent")).toBe(true);
    });

    it("fills quantity 1 only for matching single-item DE Mod/Arcane/Blueprint slots", () => {
        const modRoute = route({
            rewardItemId: "mods:/Lotus/Upgrades/Mods/Rifle/DualStat/WildfireMod",
            rewardAlias: {
                value: "Wildfire", scope: "exact-source", sourceDataset: "test", rationale: "test",
                evidence: { source: "wfcd", dataset: "test", confidence: "verified" },
            },
            sourceId: "data:transient/nightmare-mode-rewards",
            context: { tableId: "dynamic-location/data:transient/nightmare-mode-rewards", rotation: "A" },
            chance: { kind: "known", value: 0.1897, semantics: "table-slot" },
        });
        const resourceRoute = route({
            rewardItemId: "items:/Lotus/Types/Items/MiscItems/ArgonCrystal",
            rewardAlias: {
                value: "Argon Crystal", scope: "exact-source", sourceDataset: "test", rationale: "test",
                evidence: { source: "wfcd", dataset: "test", confidence: "verified" },
            },
        });
        const result = reconcileMilestone6Routes([modRoute, resourceRoute], [
            { section: "Dynamic Location Rewards", sourceId: "data:transient/nightmare-mode-rewards", label: "Wildfire", chance: 0.1897, rotation: "A" },
            { section: "Cetus Bounty Rewards", sourceId: "data:bounty/cetus/level-5-15-cetus-bounty", label: "Argon Crystal", chance: 0.25, rotation: "A" },
        ]);
        expect(result[0]?.quantityMin).toBe(1);
        expect(result[0]?.quantityMax).toBe(1);
        expect(result[0]?.prerequisites.map((p) => p.id)).toEqual(["activity_nightmare_missions"]);
        expect(classifyRouteAvailability(result[0]!)).toBe("permanent");
        expect(result[1]?.quantityMin).toBeNull();
        expect(result[1]?.quantityMax).toBeNull();
    });

    it("uses Sanctum Anatomica and Narmer prerequisites instead of generic region fallbacks", () => {
        const result = reconcileMilestone6Routes([
            route({
                sourceId: "data:node/deimos/munio",
                context: { nodeId: "data:node/deimos/munio", gameMode: "Mirror Defense", isEvent: false },
                availability: "available",
            }),
            route({
                sourceId: "data:bounty/cetus/level-50-70-cetus-bounty",
                context: { bountyTier: "Level 50 - 70 Cetus Bounty", stageLabel: "Stage 1", rotation: "A" },
            }),
        ], []);
        expect(result[0]?.prerequisites.map((p) => p.id)).toEqual(["quest_whispers_in_the_walls", "hub_sanctum_anatomica"]);
        expect(result[1]?.prerequisites.map((p) => p.id)).toEqual(["hub_cetus", "quest_the_new_war"]);
    });

    it("leaves protected reviewed items, curated routes, and quantity-pinned routes untouched", () => {
        const original = route({ rewardItemId: "items:/Lotus/Types/Items/MiscItems/ControlModule" });
        const curated = route({ id: "route:tyana-fragment/abc123", sourceId: "data:node/mars/tyana-pass", context: { nodeId: "data:node/mars/tyana-pass", isEvent: false } });
        const pinnedMod = route({
            id: "route:000000000000000000000002",
            rewardItemId: "mods:/Lotus/Upgrades/Mods/Rifle/DualStat/WildfireMod",
            rewardAlias: {
                value: "Wildfire", scope: "exact-source", sourceDataset: "test", rationale: "test",
                evidence: { source: "wfcd", dataset: "test", confidence: "verified" },
            },
            sourceId: "data:transient/nightmare-mode-rewards",
            context: { tableId: "dynamic-location/data:transient/nightmare-mode-rewards", rotation: "A" },
            chance: { kind: "known", value: 0.1897, semantics: "table-slot" },
        });
        const result = reconcileMilestone6Routes(
            [original, curated, pinnedMod],
            [{ section: "Dynamic Location Rewards", sourceId: "data:transient/nightmare-mode-rewards", label: "Wildfire", chance: 0.1897, rotation: "A" }],
            new Set([original.rewardItemId]),
            new Set([pinnedMod.id]),
        );
        expect(result.slice(0, 2)).toEqual([original, curated]);
        expect(result[2]?.quantityMin).toBeNull();
        expect(result[2]?.quantityMax).toBeNull();
    });

    it("does not invent quantity bounds when DE publishes only a chance", () => {
        const result = reconcileMilestone6Routes([route({ quantityMin: null, quantityMax: null })], [], new Set());
        expect(result[0]?.quantityMin).toBeNull();
        expect(result[0]?.quantityMax).toBeNull();
    });
});
