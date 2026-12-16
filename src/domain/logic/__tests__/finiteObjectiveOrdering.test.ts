import { describe, expect, it } from "vitest";
import { isFiniteObjectiveBetter } from "../buildOptimizerCore";
import { debugEvaluateFixedWindowDps } from "../buildOptimizerCore";
import { getWeaponCatalog, withSelectedAttack } from "../../catalog/weaponCatalog";

describe("finite objective ordering", () => {
    it("reports the strict-window kill time separately from the delayed status tail", () => {
        const source = getWeaponCatalog().find((weapon) => weapon.name === "Braton Prime")!;
        const selected = withSelectedAttack(source, 0);
        const zeroDamage = Object.fromEntries(Object.keys(selected.damage).map((key) => [key, 0]));
        const weapon = { ...selected, damage: { ...zeroDamage, slash: 100, total: 100 } as typeof selected.damage,
            critChance: 0, statusChance: 1, multishot: 1, fireRate: 0.1, magazineSize: 100, reloadTime: 0 };
        const result = debugEvaluateFixedWindowDps(weapon, [], "", {
            health: 260, armor: 0, shields: 0, overguard: 0,
        }, { mode: "initial" }, null, { includeStrictWindowBreakdown: true });
        expect(result.timeToKillSeconds).not.toBeNull();
        expect(result.timeToKillSeconds!).toBeGreaterThanOrEqual(5);
        expect(result.strictWindowBreakdown!.timeToKillSeconds).toBeNull();
    });

    it("prefers the faster kill when fixed-window applied damage is capped", () => {
        const slow = { score: 400_000, timeToKillSeconds: 3.9 };
        const fast = { score: 400_000, timeToKillSeconds: 2.1 };
        expect(isFiniteObjectiveBetter("windowDps", fast, slow)).toBe(true);
        expect(isFiniteObjectiveBetter("windowDps", slow, fast)).toBe(false);
        expect(isFiniteObjectiveBetter("windowDps", fast, fast)).toBe(false);
    });

    it("keeps applied window damage primary and does not invent a missing kill time", () => {
        const partial = { score: 300_000, timeToKillSeconds: null };
        const killed = { score: 400_000, timeToKillSeconds: 3 };
        expect(isFiniteObjectiveBetter("windowDps", killed, partial)).toBe(true);
        expect(isFiniteObjectiveBetter("windowDps", { ...killed, timeToKillSeconds: null }, killed)).toBe(false);
        expect(isFiniteObjectiveBetter("windowDps", killed, { ...killed, timeToKillSeconds: null })).toBe(false);
    });
});
