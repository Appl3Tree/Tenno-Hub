import { describe, expect, it } from "vitest";
import type { ModEntry } from "../../src/domain/catalog/modCatalog";
import { resolveBuildReplayMod } from "../resolveBuildReplayMod";

const mod = (path: string, fusionLimit: number): ModEntry => ({
    path, uniqueName: path, name: "Sure Shot", fusionLimit,
} as ModEntry);

describe("saved build mod resolution", () => {
    it("selects the standard mod over equally named training variants", () => {
        const standard = mod("/Pistol/WeaponStunChanceMod", 5);
        const pool = [mod("/Pistol/Beginner/WeaponStunChanceModBeginner", 3),
            mod("/Pistol/Intermediate/WeaponStunChanceModIntermediate", 5), standard];
        expect(resolveBuildReplayMod(pool, "sure shot", 3)).toBe(standard);
        expect(resolveBuildReplayMod(pool, "Sure Shot", 5)).toBe(standard);
    });

    it("requires an identity when standard variants remain ambiguous", () => {
        const first = mod("/First", 5);
        const second = mod("/Second", 5);
        expect(() => resolveBuildReplayMod([first, second], "Sure Shot", 5)).toThrow("uniqueName");
        expect(resolveBuildReplayMod([first, second], "Sure Shot", 5, second.uniqueName)).toBe(second);
        expect(() => resolveBuildReplayMod([first], "Sure Shot", 6)).toThrow();
    });
});
