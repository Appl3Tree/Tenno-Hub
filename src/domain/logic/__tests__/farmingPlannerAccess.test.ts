import { describe, expect, it } from "vitest";
import { PR } from "../../ids/prereqIds";
import { getVisibleFarmingGoalLabelsById } from "../farmingGoalLabels";
import {
    canRevealSpoilerRegion,
    canShowFarmingCatalogItem,
    canShowFarmingSource,
    getSpoilerRegionForCatalogItem,
    getSpoilerRegionForSource,
} from "../farmingPlannerAccess";

describe("Farming Planner spoiler access", () => {
    it("keeps Duviri and Tau mission routes behind their existing chart quest gates", () => {
        expect(getSpoilerRegionForSource("data:missionreward/duviri/the-circuit")).toBe("duviri");
        expect(getSpoilerRegionForSource("data:missionreward/fornax/survival")).toBe("tau");
        expect(getSpoilerRegionForSource("data:missionreward/perita/coral/rotationa")).toBe("tau");
        expect(getSpoilerRegionForSource("data:node/dark-refractory-deimos/the-guilty")).toBeNull();

        expect(canShowFarmingSource("data:missionreward/duviri/the-circuit", "Duviri Circuit", {}, true)).toBe(false);
        expect(canShowFarmingSource("data:missionreward/fornax/survival", "Fornax Survival", {}, true)).toBe(false);
        expect(canShowFarmingSource("data:missionreward/fornax/survival", "Fornax Survival", {}, false)).toBe(true);
    });

    it("reveals Tau only after all three prologues and the Tau quest are marked", () => {
        const completed = {
            [PR.TAU_PROLOGUE_LUA]: true,
            [PR.TAU_PROLOGUE_VESSEL]: true,
            [PR.TAU_PROLOGUE_ERIS_MORTEM]: true,
            [PR.TAU_QUEST]: true,
        };
        expect(canRevealSpoilerRegion("tau", {}, true)).toBe(false);
        expect(canRevealSpoilerRegion("tau", completed, true)).toBe(true);
        expect(canRevealSpoilerRegion("tau", {}, false)).toBe(true);
    });

    it("protects exact Tau and Duviri catalog paths even when their route names are generic", () => {
        const tauResource = "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon";
        const duviriResource = "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriRockItem";
        expect(getSpoilerRegionForCatalogItem(tauResource)).toBe("tau");
        expect(getSpoilerRegionForCatalogItem(duviriResource)).toBe("duviri");
        expect(canShowFarmingCatalogItem(tauResource, {}, true)).toBe(false);
        expect(canShowFarmingCatalogItem(duviriResource, {}, true)).toBe(false);
        expect(canShowFarmingCatalogItem(tauResource, {}, false)).toBe(true);
    });

    it("does not expose spoiler-protected goal names through shared farming recommendations", () => {
        const tauResource = "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon";
        const goals = [
            { id: "tau-goal", type: "item" as const, catalogId: tauResource, qty: 1, isActive: true, createdAtIso: "", updatedAtIso: "" },
            { id: "inactive-goal", type: "item" as const, catalogId: "items:/Lotus/Powersuits/Rhino/RhinoPrime", qty: 1, isActive: false, createdAtIso: "", updatedAtIso: "" },
            { id: "visible-goal", type: "item" as const, catalogId: "items:/Lotus/Powersuits/Rhino/RhinoPrime", qty: 1, isActive: true, createdAtIso: "", updatedAtIso: "" },
        ];

        const protectedLabels = getVisibleFarmingGoalLabelsById(goals, {}, true);
        expect(protectedLabels.has("tau-goal")).toBe(false);
        expect(protectedLabels.has("inactive-goal")).toBe(false);
        expect(protectedLabels.get("visible-goal")).toBe("Rhino Prime");
        expect(getVisibleFarmingGoalLabelsById(goals, {}, false).get("tau-goal")).toBe("Distilled Lashali");
    });

    it("reveals Duviri only after the quest and Saturn–Uranus junction are marked", () => {
        const completed = {
            [PR.DUVIRI_PARADOX]: true,
            [PR.JUNCTION_SATURN_URANUS]: true,
        };
        expect(canRevealSpoilerRegion("duviri", {}, true)).toBe(false);
        expect(canRevealSpoilerRegion("duviri", completed, true)).toBe(true);
        expect(canRevealSpoilerRegion("duviri", {}, false)).toBe(true);
    });
});
