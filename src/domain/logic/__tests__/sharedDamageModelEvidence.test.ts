import { describe, expect, it } from "vitest";
import { emptyEffect } from "../../catalog/modEffectUtils";
import type { ModEffect, ModEntry } from "../../catalog/modCatalog";
import type { WeaponEntry } from "../../catalog/weaponCatalog";
import { buildCustomRivenEntry, CURRENT_RIVEN_STAT_MULTIPLIER, type CustomRivenRecord } from "../../rivens";
import { migrateToUserStateV2 } from "../../../store/migrations";
import { makeDefaultState, ProgressPackSchemaV2, replaceProgressPackState } from "../../../store/progressPack";
import { calculateBuild } from "../damageCalc";
import { computeCapacity, fitsWithinCapacity } from "../capacityCalc";
import { assignModsToSlots } from "../optimizerCapacityAndSlots";
import { isFiniteObjectiveBetter, scoreStrictFixedWindowDps } from "../optimizerScoring";
import { getDirectDamageEligibleStatusTypes, normalizeExternalStatusTypes } from "../uniqueStatusRules";
import { debugEvaluateStrictFixedWindowDps, makeWeapon } from "./buildOptimizerTestHelpers";

const weaponFixture = makeWeapon({ critChance: 0, statusChance: 0, fireRate: 1 });
const damageFixture = { ...weaponFixture.damage, total: 64, impact: 0, puncture: 0, slash: 0, toxin: 0 };
const initial = { mode: "initial" } as const;
const modEffect = (stats: Partial<ModEffect>): ModEffect => ({ ...emptyEffect(), ...stats });
const rivenFixture: CustomRivenRecord = {
    id: "riven-fixture", name: "Test Riven", sourceWeaponUniqueName: weaponFixture.uniqueName,
    sourceWeaponName: weaponFixture.name, sourceWeaponDisposition: CURRENT_RIVEN_STAT_MULTIPLIER,
    familyKey: "test weapon", polarity: "madurai", drain: 18,
    stats: [{ stat: "heatDamage", value: 25 }, { stat: "toxinDamage", value: 50 }],
    createdAtIso: "2026-12-01T00:00:00.000Z", updatedAtIso: "2026-12-01T00:00:00.000Z",
};

function damageChannels(damage: WeaponEntry["damage"], effects: ModEffect[] = []) {
    const stats = calculateBuild({ ...weaponFixture, damage }, effects, "", { conditionalState: initial }).modded;
    return Object.fromEntries(Object.entries(stats.damageBreakdownBeforePerStatus).filter(([, value]) => value > 0));
}

function capacityMod(name: string, baseDrain: number, overrides: Partial<ModEntry> = {}): ModEntry {
    const effect = emptyEffect();
    return {
        name, path: `/Test/${name}`, uniqueName: name, compatBucket: "Rifle", rawCompatName: "Rifle",
        incompatibilityGroup: name, rarity: "Common", fusionLimit: 5, polarity: "madurai",
        baseDrain, drain: baseDrain + 5, isExilus: false, isAura: false, isStance: false,
        effect, effectsByRank: Array<ModEffect>(6).fill(effect), statsLabel: "", statsTextByRank: [],
        hasDamageEffect: false, compatibilityTags: [], incompatibilityTags: [], ...overrides,
    };
}

describe("shared Damage 3.0 model evidence — local fixtures, not native or global optimizer parity", () => {
    it("quantizes in thirty-seconds of modded base damage, not the sum of IPS and elemental channels", () => {
        const damage = { ...damageFixture, impact: 5, slash: 59 };
        expect(damageChannels(damage)).toEqual({ impact: 6, slash: 60 });
        // Quantum = 64/32 = 2. Raw Impact becomes 7.5, and Heat is added
        // at 12.8; neither bonus changes the quantized 60 Slash.
        expect(damageChannels(damage, [modEffect({ impactBonus: 0.5, heatBonus: 0.2 })]))
            .toEqual({ impact: 8, slash: 60, heat: 12 });
        // A uniform base-damage multiplier instead scales the quantum and each result by 1.5.
        expect(damageChannels(damage, [modEffect({ impactBonus: 0.5, heatBonus: 0.2, damageBonus: 0.5 })]))
            .toEqual({ impact: 12, slash: 90, heat: 18 });
    });

    it("combines innate HCET, slotted elements and bottom-up Riven elements in source order", () => {
        const damage = { ...damageFixture, heat: 16, cold: 16, electricity: 16, toxin: 16 };
        const cold = modEffect({ coldBonus: 0.5 });
        const riven = buildCustomRivenEntry(rivenFixture).effect;
        expect(damageChannels(damage)).toEqual({ blast: 32, corrosive: 32 });
        expect(damageChannels(damage, [cold, riven])).toEqual({ radiation: 48, viral: 96 });
        expect(damageChannels(damage, [riven, cold])).toEqual({ gas: 80, magnetic: 64 });
    });

    it("keeps Tau separate from IPS conversion, preserving Tau and IPS in migrated planner settings", () => {
        const damage = { ...damageFixture, impact: 16, puncture: 8, slash: 8, tau: 32 };
        const conversion = modEffect({ physicalDamageConversion: "slash" });
        expect(damageChannels(damage, [conversion])).toEqual({ slash: 32, tau: 32 });

        const raw = makeDefaultState();
        raw.modBuilder = { ownedModNames: [], savedBuilds: [{
            id: "tau-ips", name: "Tau and IPS", weaponUniqueName: weaponFixture.uniqueName, weaponName: weaponFixture.name,
            slotModUniqueNames: [], slotPolarities: [], weaponRank: 30, hasCatalyst: false, hasExilus: false,
            createdAt: "2026-12-01T00:00:00.000Z",
            plannerConfig: { externalStatusTypes: ["impact", "puncture", "slash", "tau"] },
        }] };
        const migrated = migrateToUserStateV2(JSON.parse(JSON.stringify(raw)));
        const restored = replaceProgressPackState(ProgressPackSchemaV2.parse(migrated));
        const statuses = normalizeExternalStatusTypes(restored.modBuilder?.savedBuilds[0]?.plannerConfig?.externalStatusTypes);
        expect(statuses).toEqual(["impact", "puncture", "slash", "tau"]);
        expect([...getDirectDamageEligibleStatusTypes(statuses)]).toEqual(["impact", "puncture", "slash"]);
    });

    it("agrees on the exact capacity edge for ranked mods, Exilus and a polarized Stance", () => {
        const capacity = { weaponRank: 15, masteryRank: 0, hasCatalyst: false, canOverLevel: false };
        const main = [capacityMod("First", 7), capacityMod("Second", 11)];
        const ranks = [2, 2];
        const mainPols = ["madurai", "madurai"];
        const extraSlots = [
            { mod: capacityMod("Exilus", 7, { isExilus: true }), rank: 0, polarity: "vazarin" },
            { mod: capacityMod("Stance", -1, { isStance: true }), rank: 2, polarity: "madurai" },
        ];
        const { slotMods, slotRanks, resultPolarities } = assignModsToSlots(main, ranks, mainPols, 2, false);
        expect(slotMods).toEqual(main);
        expect(slotRanks).toEqual(ranks);
        expect(resultPolarities).toEqual(mainPols);
        expect(fitsWithinCapacity(capacity, resultPolarities, slotMods, slotRanks, extraSlots)).toBe(true);
        expect(fitsWithinCapacity(capacity, ["vazarin", "madurai"], main, ranks, extraSlots)).toBe(false);
        const summary = computeCapacity(capacity,
            [...mainPols, ...extraSlots.map((slot) => slot.polarity)].map((polarity) => ({ polarity })),
            [...main, ...extraSlots.map((slot) => slot.mod)], [...ranks, 0, 2]);
        expect(summary.slotBreakdown.map((slot) => slot.effectiveDrain)).toEqual([5, 7, 9, -6]);
        expect(summary).toMatchObject({ remainingCapacity: 0, overCapacity: false });
    });

    it("scores deterministic target pools in a half-open window and orders only the tested local candidates", () => {
        const weapon = { ...weaponFixture, damage: { ...damageFixture, impact: 64 } };
        const profile = { health: 320, shields: 64, armor: 0, overguard: 0 };
        // Five direct hits at t=0..4, not six including t=5; the first hit only removes Shields.
        const window = debugEvaluateStrictFixedWindowDps(weapon, [], "", profile, initial);
        expect(window.strictWindowBreakdown).toMatchObject({
            damageInWindow: 320, damagePerSecond: 64, timeToKillSeconds: null,
            directDamageByPool: { health: 256, shields: 64, overguard: 0 },
        });
        // Both candidates exhaust the same smaller pool. Only the faster kill wins the local tie.
        const smallerProfile = { ...profile, health: 256 };
        const faster = [modEffect({ fireRateBonus: 1 })];
        const slowWindow = debugEvaluateStrictFixedWindowDps(weapon, [], "", smallerProfile, initial);
        const fastWindow = debugEvaluateStrictFixedWindowDps(weapon, faster, "", smallerProfile, initial);
        expect(scoreStrictFixedWindowDps(weapon, faster, "", smallerProfile, initial)).toBe(64);
        expect(slowWindow.strictWindowBreakdown?.timeToKillSeconds).toBe(4);
        expect(fastWindow.strictWindowBreakdown?.timeToKillSeconds).toBe(2);
        expect(isFiniteObjectiveBetter("windowDps", { score: 64, timeToKillSeconds: 2 }, { score: 64, timeToKillSeconds: 4 })).toBe(true);
    });
});
