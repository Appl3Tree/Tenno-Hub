import { describe, expect, it } from "vitest";
import {
    classifySteelPathScope,
    getSteelPathEnemyLevels,
    getSteelPathModifierSummary,
} from "../steelPathScaling";

describe("steelPathScaling", () => {
    it("applies +100 levels to ordinary Origin missions and +50 to space Archwing and Railjack", () => {
        const standard = getSteelPathEnemyLevels(
            { id: "node:mr/earth/e-prime", planetId: "planet:earth", name: "E Prime", nodeType: "mission", missionType: "Exterminate", minEnemyLevel: 1, maxEnemyLevel: 3 },
            true,
        );
        expect(standard).toEqual({ min: 101, max: 103, levelDelta: 100, scope: "standard" });

        const spaceAw = getSteelPathEnemyLevels(
            { id: "node:mr/venus/montes", planetId: "planet:venus", name: "Montes", nodeType: "mission", missionType: "Exterminate (Archwing)", minEnemyLevel: 3, maxEnemyLevel: 8 },
            true,
        );
        expect(spaceAw).toEqual({ min: 53, max: 58, levelDelta: 50, scope: "archwing_space" });

        const railjack = getSteelPathEnemyLevels(
            { id: "node:mr/earth/sovar-strait", planetId: "region:earth_proxima", name: "Sover Strait", nodeType: "mission", missionType: "Skirmish", minEnemyLevel: 15, maxEnemyLevel: 20 },
            true,
        );
        expect(railjack).toEqual({ min: 65, max: 70, levelDelta: 50, scope: "railjack" });
        expect(getSteelPathModifierSummary({ id: "node:mr/earth/sovar-strait", planetId: "region:earth_proxima", name: "Sover Strait", nodeType: "mission", missionType: "Skirmish" }).modDropChanceBonusPct).toBe(0);
    });

    it("keeps Uranus Grineer Sealab submersible Archwing at +100 levels", () => {
        const sealab = getSteelPathEnemyLevels(
            { id: "node:mr/uranus/sycorax", planetId: "planet:uranus", name: "Sycorax", nodeType: "mission", missionType: "Exterminate (Archwing)", tileset: "Grineer Sealab", minEnemyLevel: 24, maxEnemyLevel: 26 },
            true,
        );
        expect(sealab).toEqual({ min: 124, max: 126, levelDelta: 100, scope: "standard" });
    });

    it("applies +20 with 1x HP/Shields to Duviri open landscape vs +100 / 2.5x to Circuit and Isleweaver", () => {
        const exp = getSteelPathEnemyLevels(
            { id: "node:duviri/experience", planetId: "region:duviri", name: "The Duviri Experience", nodeType: "mission", missionType: "Free Roam", minEnemyLevel: 20, maxEnemyLevel: 20 },
            true,
        );
        expect(exp).toEqual({ min: 40, max: 40, levelDelta: 20, scope: "duviri_landscape" });
        expect(getSteelPathModifierSummary({ id: "node:duviri/experience", planetId: "region:duviri", name: "The Duviri Experience", nodeType: "mission" }).healthMultiplier).toBe(1);

        const circuit = getSteelPathEnemyLevels(
            { id: "node:mr/duviri/the-circuit", planetId: "region:duviri", name: "The Circuit", nodeType: "mission", missionType: "Endless", minEnemyLevel: 20, maxEnemyLevel: 20 },
            true,
        );
        expect(circuit).toEqual({ min: 120, max: 120, levelDelta: 100, scope: "duviri_undercroft" });
        expect(getSteelPathModifierSummary({ id: "node:mr/duviri/the-circuit", planetId: "region:duviri", name: "The Circuit", nodeType: "mission" }).healthMultiplier).toBe(2.5);
    });

    it("classifies Tau nodes with Hokra Brothers and excludes Hubs and Sanctuary from Steel Path", () => {
        const tauSummary = getSteelPathModifierSummary({
            id: "node:mr/fornax/assassination",
            planetId: "region:tau_fornax",
            name: "Assassination",
            nodeType: "mission",
            missionType: "Assassination",
        });
        expect(tauSummary.scope).toBe("tau");
        expect(tauSummary.levelDelta).toBe(100);
        expect(tauSummary.miniBossLabel).toContain("Hokra Brothers");

        expect(classifySteelPathScope({ id: "node:mr/sanctuary/sanctuary-onslaught", planetId: "region:sanctuary", name: "Sanctuary Onslaught", nodeType: "mission" })).toBe("not_applicable");
        expect(classifySteelPathScope({ id: "node:hub/earth/cetus", planetId: "planet:earth", name: "Cetus", nodeType: "hub" })).toBe("not_applicable");
    });
});
