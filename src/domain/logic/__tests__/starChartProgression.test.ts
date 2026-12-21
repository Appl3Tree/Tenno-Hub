import { describe, expect, it } from "vitest";
import { EXPORT_REGIONS } from "../../catalog/starChart/exportRegions";
import { STAR_CHART_NODES } from "../../catalog/starChart/nodes";
import {
    getNightmareUnlockedPlanetIds,
    isSteelPathUnlockedFromNodeCompletion,
} from "../starChartProgression";

function completionMapWithout(...excludedIds: string[]): Record<string, boolean> {
    const excluded = new Set(excludedIds);
    return Object.fromEntries(
        STAR_CHART_NODES
            .filter((node) => !excluded.has(node.id))
            .map((node) => [node.id, true]),
    );
}

describe("Star Chart completion progression", () => {
    it("unlocks Steel Path after all tracked catalog nodes are complete", () => {
        expect(isSteelPathUnlockedFromNodeCompletion(completionMapWithout())).toBe(true);
    });

    it("does not require post-New-War and optional nodes for Steel Path", () => {
        expect(isSteelPathUnlockedFromNodeCompletion(completionMapWithout(
            "node:mr/uranus/brutus",
            "node:mr/mars/tyana-pass",
            "node:mr/earth/sayas-visions",
            "node:mr/lua/yuvarium",
            "node:mr/lua/circulus",
            "node:mr/deimos/effervo",
            "node:mr/deimos/nex",
            "node:mr/deimos/persto",
            "node:mr/deimos/cambire",
            "node:mr/deimos/munio",
            "node:mr/deimos/armatus",
        ))).toBe(true);
    });

    it("uses the authoritative DE mastery XP total", () => {
        const total = Object.values(EXPORT_REGIONS).reduce((sum, node) => sum + node.masteryExp, 0);
        expect(total).toBe(27_569);
    });

    it("restricts Nightmare completion to Origin System planets", () => {
        const completed = completionMapWithout();
        expect(getNightmareUnlockedPlanetIds(completed)).toEqual([
            "planet:ceres",
            "planet:deimos",
            "planet:earth",
            "planet:eris",
            "planet:europa",
            "planet:jupiter",
            "planet:mars",
            "planet:mercury",
            "planet:neptune",
            "planet:phobos",
            "planet:pluto",
            "planet:saturn",
            "planet:sedna",
            "planet:uranus",
            "planet:venus",
        ]);
    });
});
