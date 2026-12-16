import { describe, expect, it } from "vitest";
import {
    calculateDirectDamageToInitialPools,
    calculateStatusTickToTargetPools,
    effectiveDamageProgressMultiplier,
    getDiscreteProjectileCountOutcomes,
    simulateDirectAttackSequence,
    simulateExpectedWeaponEncounter,
} from "../targetDamage";
import { enemyArmorDamageMultiplier } from "../damageRuleset";
import type {
    WeaponAttackLingeringDamageRule,
    WeaponAutoSpoolCadenceRule,
    WeaponAutoSpoolShotSequenceRule,
    WeaponDamageRampRule,
} from "../../catalog/weaponCatalog";
import type { AttachedAttackTickProfile } from "../damageCalc";

const phantasmaRamp: WeaponDamageRampRule = {
    minimumDamageMultiplier: 0.15,
    rampToFullSeconds: 0.6,
    idleBeforeDecaySeconds: 0.8,
    decayToMinimumSeconds: 2,
};
const testAutoSpoolCadence: WeaponAutoSpoolCadenceRule = {
    roundsToFullRate: 3,
    startingRateFraction: 0.5,
    rateIncreasePerShotFraction: 0.25,
    sourceUrl: "https://wiki.warframe.com/w/Fire_Rate",
};
const kohmakAutoSpoolCadence: WeaponAutoSpoolCadenceRule = {
    roundsToFullRate: 4,
    startingRateFraction: 0.20,
    rateIncreasePerShotFraction: 0.32,
    sourceUrl: "https://wiki.warframe.com/w/Kohmak",
};
const kohmakShotSequence: WeaponAutoSpoolShotSequenceRule = {
    maxProjectiles: 5,
    projectilesAddedPerShot: 1,
    ammoCostAtMaximumProjectiles: 5 / 3,
    minimumAmmoCostPerShot: 1,
    sourceUrl: "https://wiki.warframe.com/w/Kohmak",
};
const toridCloudRule: WeaponAttackLingeringDamageRule = {
    componentAttackName: "Poison Cloud",
    firstTickDelaySeconds: 1,
    tickIntervalSeconds: 1,
    tickCount: 10,
    attachedToDirectTarget: true,
    stacks: true,
    sourceUrl: "https://wiki.warframe.com/w/Torid",
};

function makeToridCloudProfile(projectiles = 1): AttachedAttackTickProfile {
    return {
        damageByType: { toxin: 40 },
        rawDamageByType: { toxin: 40 },
        baseDamageTotal: 40,
        expectedHitDamageMultiplier: 1,
        critChance: 0,
        critMultiplier: 1,
        critTierEnhancementChance: 0,
        hitLocation: { canHeadshot: false },
        expectedProjectiles: projectiles,
        expectedDamageMultiplier: projectiles,
        statusProcWeightsByType: { toxin: 1 },
        statusRollsPerAttack: 0,
        forcedStatusApplicationsPerAttackByType: {},
        dotDamagePerAttackByType: {},
        dotDamagePerApplicationByType: {},
        dotSeedDamagePerApplicationByType: {},
        dotAccumulatorDamagePerApplicationByType: {},
        blastExpectedExpiryDamagePerShot: 0,
        statusDurationMultiplier: 1,
        directDamagePerStatusBonus: 0,
        conditionOverloadDamagePerStatusBonus: 0,
        conditionOverloadApplies: false,
        intrinsicDamagePerStatusBonus: 0,
        intrinsicDamagePerStatusMode: "additiveBase",
        totalDamageBonus: 0,
        uniqueStatusProcsPerAttack: [],
    };
}

describe("target damage progress across defense pools", () => {
    for (const bypassType of ["toxin", "true"] as const) {
        it(`ends finite scoring when ${bypassType} damage empties Health behind intact Shields`, () => {
            const input = {
                damageByType: { [bypassType]: 100 },
                health: 50,
                shields: 500,
                overguard: 0,
                armor: 0,
                faction: "",
                attackIntervalSeconds: 1,
            };
            const encounter = simulateExpectedWeaponEncounter({
                ...input,
                maxAttacks: 2,
                maxDurationSeconds: 1,
            });
            const directSequence = simulateDirectAttackSequence(input);

            expect(encounter.timeToKillSeconds).toBe(0);
            expect(encounter.directDamageByPool.health).toBe(50);
            expect(encounter.directDamageByPool.shields).toBe(0);
            expect(encounter.remainingPools).toEqual({ overguard: 0, shields: 0, health: 0 });
            expect(directSequence.timeToKillSeconds).toBe(0);
            expect(directSequence.damageByPool.health).toBe(50);
        });
    }

    it("includes events immediately before a fixed-window endpoint", () => {
        const input = {
            damageByType: { impact: 10 }, health: 100, shields: 0, overguard: 0,
            armor: 0, faction: "", attackIntervalSeconds: 1, maxAttacks: 1,
            maxDurationSeconds: 5, attackWindowSeconds: 5, stopAtSeconds: 5,
        };
        expect(simulateExpectedWeaponEncounter({ ...input, initialAttackDelaySeconds: 5 - 5e-10 }).attacks).toBe(1);
        expect(simulateExpectedWeaponEncounter({ ...input, initialAttackDelaySeconds: 5 }).attacks).toBe(0);
        expect(simulateExpectedWeaponEncounter({ ...input, initialAttackDelaySeconds: 5 + 5e-10 }).attacks).toBe(0);

        const dot = {
            ...input, damageByType: {}, health: 1_000,
            statusProcWeightsByType: { slash: 1 }, statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 1 }, dotDamagePerApplicationByType: { slash: 1 },
        };
        expect(simulateExpectedWeaponEncounter({ ...dot, initialAttackDelaySeconds: 4 - 5e-10 }).statusDamageByPool.health).toBeCloseTo(1 / 6, 12);
        expect(simulateExpectedWeaponEncounter({ ...dot, initialAttackDelaySeconds: 4 }).statusDamageByPool.health).toBe(0);
    });

    it("excludes nominally simultaneous events at a half-open decimal endpoint", () => {
        const input = {
            damageByType: { impact: 10 }, health: 1_000, shields: 0, overguard: 0,
            armor: 0, faction: "", attackIntervalSeconds: 0.7, infiniteAmmoActive: true,
            maxAttacks: 10, maxDurationSeconds: 3, attackWindowSeconds: 2.1, stopAtSeconds: 2.1,
        };
        const atBoundary = simulateExpectedWeaponEncounter(input);
        expect(atBoundary.attacks).toBe(3);
        expect(atBoundary.directDamageByPool.health).toBe(30);
        expect(simulateExpectedWeaponEncounter({ ...input, stopAtSeconds: 2.1 + 5e-10,
            attackWindowSeconds: 2.1 + 5e-10 }).attacks).toBe(4);
    });

    it("keeps attacks and status ticks beyond the inclusive simulation limit out", () => {
        const input = {
            damageByType: { impact: 10 }, health: 1_000, shields: 0, overguard: 0,
            armor: 0, faction: "", attackIntervalSeconds: 1, maxAttacks: 1, maxDurationSeconds: 1,
        };
        expect(simulateExpectedWeaponEncounter({ ...input, initialAttackDelaySeconds: 1 }).attacks).toBe(1);
        expect(simulateExpectedWeaponEncounter({ ...input, initialAttackDelaySeconds: 1 + 5e-10 }).attacks).toBe(0);
        const dot = { ...input, damageByType: {}, forcedStatusApplicationsPerAttackByType: { slash: 1 },
            dotDamagePerAttackByType: { slash: 60 }, dotDamagePerApplicationByType: { slash: 60 } };
        expect(simulateExpectedWeaponEncounter(dot).statusDamageByPool.health).toBe(10);
        expect(simulateExpectedWeaponEncounter({ ...dot, initialAttackDelaySeconds: 5e-10 })
            .statusDamageByPool.health).toBe(0);
    });

    it("resolves a status tick before a slightly later attack", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 2, shields: 0, overguard: 0,
            armor: 0, faction: "", attackIntervalSeconds: 1 + 5e-10, maxAttacks: 2,
            maxDurationSeconds: 3, statusProcWeightsByType: { slash: 1 }, statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 10 }, dotDamagePerApplicationByType: { slash: 10 },
        });
        expect(result.attacks).toBe(1);
        expect(result.timeToKillSeconds).toBe(1);
    });

    it("uses a half-open fixed window for attacks and attached damage ticks", () => {
        const direct = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            infiniteAmmoActive: true,
            maxAttacks: 20,
            maxDurationSeconds: 5,
            stopAtSeconds: 5,
        });

        expect(direct.attacks).toBe(5);
        expect(direct.directDamageByPool.health).toBe(50);
        expect(direct.evaluatedDurationSeconds).toBe(5);
        expect(direct.damagePerSecond).toBe(10);

        const cloud = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 5,
            stopAtSeconds: 5,
            attachedAttackDamageSequence: {
                rule: toridCloudRule,
                profile: makeToridCloudProfile(),
            },
        });

        expect(cloud.attacks).toBe(1);
        expect(cloud.totalDamage).toBe(160);
        expect(cloud.damagePerSecond).toBe(32);
    });

    it("resolves Torid direct impact followed by ten attached cloud ticks, including multishot", () => {
        const singleProjectile = simulateExpectedWeaponEncounter({
            damageByType: { toxin: 100 },
            health: 500,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 1 / 1.5,
            shotsPerMagazine: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 12,
            attachedAttackDamageSequence: {
                rule: toridCloudRule,
                profile: makeToridCloudProfile(),
            },
        });

        expect(singleProjectile.timeToKillSeconds).toBe(10);
        expect(singleProjectile.directDamageByPool.health).toBe(500);

        const multishot = simulateExpectedWeaponEncounter({
            damageByType: { toxin: 100 },
            health: 900,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 1 / 1.5,
            shotsPerMagazine: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 12,
            attachedAttackDamageSequence: {
                rule: toridCloudRule,
                profile: makeToridCloudProfile(2),
            },
        });
        expect(multishot.timeToKillSeconds).toBe(10);
        expect(multishot.directDamageByPool.health).toBe(900);
    });

    it("adds overlapping attached cloud sequences from multiple Torid grenades", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { toxin: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 5,
            shotsPerMagazine: 2,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 20,
            attachedAttackDamageSequence: {
                rule: toridCloudRule,
                profile: makeToridCloudProfile(),
            },
        });

        expect(result.attacks).toBe(2);
        expect(result.timeToKillSeconds).toBe(15);
        expect(result.directDamageByPool.health).toBe(1_000);
    });

    it("keeps a single projectile's critical tier attached to its own Slash proc", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 18,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1 },
            statusRollsPerAttack: 0.5,
            dotDamagePerAttackByType: { slash: 30 },
            dotDamagePerApplicationByType: { slash: 60 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        // Half the direct hits are critical and immediately defeat the target.
        // The surviving noncritical history has a 50% Slash proc chance and a
        // 5-damage first tick; averaging crit and noncrit seeds before the
        // pool transition would incorrectly remove another 0.75 expected Health.
        expect(result.statusDamageByPool.health).toBeCloseTo(1.25, 8);
        expect(result.remainingPools.health).toBeCloseTo(2.75, 8);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("preserves critical and Slash histories across repeated attacks and Health capping", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 50,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1 },
            statusRollsPerAttack: 0.5,
            dotDamagePerAttackByType: { slash: 30 },
            dotDamagePerApplicationByType: { slash: 60 },
            attackIntervalSeconds: 0.5,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1,
        });

        // The two direct hits leave 30, 10, or 0 Health depending on their
        // critical outcomes. Only histories surviving both hits can receive
        // the first attack's Slash tick at t=1; its damage remains tied to
        // that projectile's critical tier (5 or 15) and its 50% proc roll.
        // Exact joint enumeration yields 37.5 direct damage, 2.5 capped Slash
        // damage, and 10 expected Health remaining. Averaging hit/DoT outcomes
        // before the per-history Health cap produces a different result.
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.health).toBeCloseTo(37.5, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(2.5, 12);
        expect(result.remainingPools.health).toBeCloseTo(10, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps critical Shield-break histories correlated with later Slash ticks and death", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10, toxin: 5 },
            health: 50,
            shields: 15,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1 },
            statusRollsPerAttack: 0.5,
            dotDamagePerAttackByType: { slash: 30 },
            dotDamagePerApplicationByType: { slash: 60 },
            attackIntervalSeconds: 0.5,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1,
        });

        // Impact consumes the 15 Shields pool while Toxin bypasses it. A
        // critical first hit can therefore move the second hit onto Health;
        // two critical hits kill on attack two, before the first Slash tick.
        // Enumerating the four ordered crit histories and the first-hit Slash
        // roll yields 15 expected Shield damage, 27.5 direct Health damage,
        // 3.125 capped Slash damage, and 19.375 expected Health remaining.
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.shields).toBeCloseTo(15, 12);
        expect(result.directDamageByPool.health).toBeCloseTo(27.5, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(3.125, 12);
        expect(result.remainingPools.shields).toBeCloseTo(0, 12);
        expect(result.remainingPools.health).toBeCloseTo(19.375, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps multishot critical seeds correlated with the projectile's Slash proc", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 20,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { slash: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 24 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // A crit on either projectile makes the two-hit event lethal, so only
        // the 25% double-normal history reaches the Slash tick. In that history
        // both eligible projectile seeds are half the average crit seed. Each
        // proc's first tick is therefore 2 (not 4), for 0.5 expected damage.
        expect(result.statusDamageByPool.health).toBeCloseTo(0.5, 8);
        // Remaining pools are probability-weighted across dead and live histories:
        // 25% retain 10 Health before the tick, then lose 0.5 expected Health.
        expect(result.remainingPools.health).toBeCloseTo(2, 8);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("retains which multishot critical seed produced each bounded Slash proc", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 25,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { slash: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 24 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // With one critical and one normal direct hit, only 5 Health remains.
        // A Slash proc from the critical projectile deals 6 at the first tick;
        // one from the normal projectile deals 2. Capping each proc history
        // gives 2.0 expected status damage across all direct-hit outcomes.
        expect(result.statusDamageByPool.health).toBeCloseTo(2, 8);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("retains projectile crit seeds when each pellet has multiple mixed status rolls", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 25,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { slash: 1, radiation: 1 },
            statusRollsPerAttack: 4,
            dotDamagePerAttackByType: { slash: 24 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // Two independent Slash/Radiation rolls happen on each pellet. With
        // one normal and one critical hit, preserve how many Slash procs came
        // from each seed before capping their combined first tick at 5 Health.
        expect(result.statusApplicationsByType.slash).toBeCloseTo(2, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(2, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(3.125, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("retains projectile crit seeds across fractional multi-roll status histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 25,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { slash: 1, radiation: 1 },
            statusRollsPerAttack: 3,
            dotDamagePerAttackByType: { slash: 24 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // Each pellet gets one full roll plus a half-probability extra roll.
        // Keeping the roll and critical-seed histories together gives 3.0
        // expected tick damage for double-normal hits and 3.6875 before the
        // 5-Health cap for one-normal/one-critical hits.
        expect(result.statusApplicationsByType.slash).toBeCloseTo(1.5, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(1.5, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(2.59375, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps multi-roll projectile crit seeds joint with mixed defense pools", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 100_000,
            shields: 62.5,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { slash: 1, radiation: 1 },
            statusRollsPerAttack: 4,
            dotDamagePerAttackByType: { slash: 48 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // Two normal pellets leave 12.5 Shields, while any critical pellet
        // breaks them. Two Slash/Radiation rolls per pellet then preserve each
        // proc's source seed: the first tick averages 4/3 Shield damage in the
        // all-normal branch and 20/3 Health damage across shield-break branches.
        expect(result.statusApplicationsByType.slash).toBeCloseTo(2, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(2, 10);
        expect(result.statusDamageByPool.shields).toBeCloseTo(4 / 3, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(20 / 3, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("retains six same-type DoT procs in a bounded mixed-crit history", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 25,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { slash: 1, radiation: 1 },
            statusRollsPerAttack: 6,
            dotDamagePerAttackByType: { slash: 24 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // Two normal pellets leave 15 Health and average 6 first-tick damage.
        // One normal plus one critical pellet leaves 5 Health; enumerating the
        // three rolls on each pellet gives 303/64 capped damage. Two critical
        // pellets kill before the tick. The exact weighted result is 495/128;
        // the four-proc fallback previously scored 5.5.
        expect(result.statusApplicationsByType.slash).toBeCloseTo(3, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(3, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(495 / 128, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("retains seven same-type DoT procs in a bounded status history", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 25,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, radiation: 1 },
            statusRollsPerAttack: 7,
            dotDamagePerAttackByType: { slash: 24 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // Seven independent binary Slash/Radiation rolls produce a binomial
        // Slash count. Six Slash ticks divide each 24-damage application into
        // four damage per proc on the first tick, capped against the 20 Health
        // left by the direct hit. Exact enumeration gives
        // 1,756/128 expected status damage; the mean-count path gives 14.
        expect(result.statusApplicationsByType.slash).toBeCloseTo(3.5, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(3.5, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(1756 / 128, 10);
        expect(result.remainingPools.health).toBeCloseTo(25 - 5 - 1756 / 128, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("retains sixteen same-type DoT procs after widening to nine-bit counts", () => {
        const evaluate = (statusRollsPerAttack: number) => simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 35,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, radiation: 1 },
            statusRollsPerAttack,
            dotDamagePerAttackByType: { slash: 24 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });
        const binomialProbability = (rolls: number, successes: number) => {
            let coefficient = 1;
            for (let index = 1; index <= successes; index++) {
                coefficient *= (rolls - successes + index) / index;
            }
            return coefficient / 2 ** rolls;
        };
        const exactDamage = (rolls: number) => Array.from({ length: rolls + 1 }, (_, slashProcs) => {
            const probability = binomialProbability(rolls, slashProcs);
            return probability * Math.min(30, slashProcs * 4);
        }).reduce((sum, damage) => sum + damage, 0);

        const fifteenRolls = evaluate(15);
        const sixteenRolls = evaluate(16);

        // Each roll selects Slash or Radiation equally. Fifteen and sixteen
        // both fit the nine-bit status-count slot, and the oracle includes the
        // 30-Health pool cap.
        expect(fifteenRolls.statusApplicationsByType.slash).toBeCloseTo(7.5, 10);
        expect(fifteenRolls.statusApplicationsByType.radiation).toBeCloseTo(7.5, 10);
        expect(fifteenRolls.statusDamageByPool.health).toBeCloseTo(exactDamage(15), 10);
        expect(fifteenRolls.statusDamageByPool.health).toBeCloseTo(26.85791015625, 10);
        expect(fifteenRolls.remainingPools.health).toBeCloseTo(35 - 5 - exactDamage(15), 10);
        expect(sixteenRolls.statusApplicationsByType.slash).toBeCloseTo(8, 10);
        expect(sixteenRolls.statusDamageByPool.health).toBeCloseTo(exactDamage(16), 10);
        expect(exactDamage(16)).toBeCloseTo(27.661529541015625, 10);
    });

    it("tracks up to 511 same-type DoT procs in a nine-bit count slot", () => {
        const evaluate = (statusRollsPerAttack: number) => simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 5 + statusRollsPerAttack / 2,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, radiation: 1 },
            statusRollsPerAttack,
            dotDamagePerAttackByType: { slash: 6 },
            dotDamagePerApplicationByType: { slash: 6 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });
        const binomialProbability = (rolls: number, successes: number) => {
            let coefficient = 1;
            for (let index = 1; index <= successes; index++) {
                coefficient *= (rolls - successes + index) / index;
            }
            return coefficient / 2 ** rolls;
        };
        const exactDamage = (rolls: number) => Array.from({ length: rolls + 1 }, (_, slashProcs) =>
            binomialProbability(rolls, slashProcs) * Math.min(rolls / 2, slashProcs),
        ).reduce((sum, damage) => sum + damage, 0);

        const thirtyTwoRolls = evaluate(32);
        const sixtyThreeRolls = evaluate(63);
        const sixtyFourRolls = evaluate(64);
        const twoFiftyFiveRolls = evaluate(255);
        const twoFiftySixRolls = evaluate(256);
        const fiveHundredElevenRolls = evaluate(511);
        const fiveHundredTwelveRolls = evaluate(512);

        // Each roll selects Slash or Radiation equally. The independent
        // binomial oracle caps first-tick damage at remaining Health (n / 2),
        // making the bounded mean-field fallback observably different. Counts
        // through 511 fit one nine-bit slot; 512 exceeds it and falls back.
        expect(thirtyTwoRolls.statusApplicationsByType.slash).toBeCloseTo(16, 10);
        expect(thirtyTwoRolls.statusApplicationsByType.radiation).toBeCloseTo(16, 10);
        expect(thirtyTwoRolls.statusDamageByPool.health).toBeCloseTo(exactDamage(32), 10);
        expect(sixtyThreeRolls.statusApplicationsByType.slash).toBeCloseTo(31.5, 10);
        expect(sixtyThreeRolls.statusApplicationsByType.radiation).toBeCloseTo(31.5, 10);
        expect(sixtyThreeRolls.statusDamageByPool.health).toBeCloseTo(exactDamage(63), 10);
        expect(sixtyFourRolls.statusDamageByPool.health).toBeCloseTo(exactDamage(64), 10);
        expect(twoFiftyFiveRolls.statusApplicationsByType.slash).toBeCloseTo(127.5, 10);
        expect(twoFiftyFiveRolls.statusApplicationsByType.radiation).toBeCloseTo(127.5, 10);
        expect(twoFiftyFiveRolls.statusDamageByPool.health).toBeCloseTo(exactDamage(255), 10);
        expect(twoFiftySixRolls.statusApplicationsByType.slash).toBeCloseTo(128, 10);
        expect(twoFiftySixRolls.statusApplicationsByType.radiation).toBeCloseTo(128, 10);
        expect(twoFiftySixRolls.statusDamageByPool.health).toBeCloseTo(exactDamage(256), 10);
        expect(twoFiftySixRolls.statusDamageByPool.health).toBeCloseTo(124.811576964087, 10);
        expect(fiveHundredElevenRolls.statusApplicationsByType.slash).toBeCloseTo(255.5, 10);
        expect(fiveHundredElevenRolls.statusApplicationsByType.radiation).toBeCloseTo(255.5, 10);
        expect(fiveHundredElevenRolls.statusDamageByPool.health).toBeCloseTo(exactDamage(511), 10);
        expect(fiveHundredElevenRolls.statusDamageByPool.health).toBeCloseTo(250.9886866578125, 10);
        expect(fiveHundredTwelveRolls.statusApplicationsByType.slash).toBeCloseTo(256, 10);
        expect(fiveHundredTwelveRolls.statusApplicationsByType.radiation).toBeCloseTo(256, 10);
        expect(fiveHundredTwelveRolls.statusDamageByPool.health).toBeCloseTo(256, 10);
        expect(twoFiftyFiveRolls.statusDamageByPool.health).toBeLessThan(127.5);
        expect(fiveHundredElevenRolls.statusDamageByPool.health).toBeLessThan(255.5);
    });

    it("keeps seven mutually exclusive status types joint through pool caps", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 16,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            directDamagePerStatusBonus: 0.1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: {
                cold: 1,
                puncture: 1,
                corrosive: 1,
                heat: 1,
                slash: 1,
                electricity: 1,
                toxin: 1,
            },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: {
                slash: 600,
                electricity: 600,
                toxin: 600,
            },
            dotDamagePerApplicationByType: {
                slash: 600,
                electricity: 600,
                toxin: 600,
            },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // One status roll selects exactly one of seven types. The configured
        // direct per-status bonus makes all seven count histories part of the
        // joint event. A selected DoT type consumes the remaining 15 Health at
        // its first tick. Exactly three of the seven possible rolls deal DoT,
        // so the exact capped mean is 45/7.
        expect(result.statusApplicationsByType.cold).toBeCloseTo(1 / 7, 10);
        expect(result.statusApplicationsByType.puncture).toBeCloseTo(1 / 7, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(1 / 7, 10);
        expect(result.statusApplicationsByType.heat).toBeCloseTo(1 / 7, 10);
        expect(result.statusApplicationsByType.electricity).toBeCloseTo(1 / 7, 10);
        expect(result.statusApplicationsByType.toxin).toBeCloseTo(1 / 7, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(1 / 7, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(45 / 7, 10);
        expect(result.remainingPools.health).toBeCloseTo(16 - 1 - 45 / 7, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps seven status types joint across two rolls before applying pool caps", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 16,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            directDamagePerStatusBonus: 0.1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: {
                cold: 1,
                puncture: 1,
                corrosive: 1,
                heat: 1,
                slash: 1,
                electricity: 1,
                toxin: 1,
            },
            statusRollsPerAttack: 2,
            dotDamagePerAttackByType: {
                slash: 600,
                electricity: 600,
                toxin: 600,
            },
            dotDamagePerApplicationByType: {
                slash: 600,
                electricity: 600,
                toxin: 600,
            },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // Two independent rolls select among seven types. The chance of no
        // configured DoT is (4/7)^2; otherwise a first tick consumes the 15
        // Health left after Impact. Thus expected status damage is
        // 15 * (1 - (4/7)^2) = 495/49. The six-type fallback collapses this
        // joint vector before applying the pool cap.
        for (const type of ["cold", "puncture", "corrosive", "heat", "slash", "electricity", "toxin"] as const) {
            expect(result.statusApplicationsByType[type]).toBeCloseTo(2 / 7, 10);
        }
        expect(result.statusDamageByPool.health).toBeCloseTo(495 / 49, 10);
        expect(result.remainingPools.health).toBeCloseTo(16 - 1 - 495 / 49, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps twelve eligible status types joint within the event-state budget", () => {
        const statusTypes = [
            "impact", "puncture", "slash", "heat", "cold", "electricity",
            "toxin", "blast", "radiation", "gas", "corrosive", "void",
        ] as const;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 16,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            directDamagePerStatusBonus: 0.1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: Object.fromEntries(statusTypes.map((type) => [type, 1])),
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 600, electricity: 600, toxin: 600 },
            dotDamagePerApplicationByType: { slash: 600, electricity: 600, toxin: 600 },
            blastStackHitDamagePerProc: 1,
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });
        // One roll selects exactly one of twelve types. Three outcomes have a
        // first tick that consumes the 15 Health left after Impact. The other
        // nine have no configured first-window DoT. The exact capped mean is
        // 45/12.
        for (const type of statusTypes) {
            expect(result.statusApplicationsByType[type] ?? 0).toBeCloseTo(1 / 12, 10);
        }
        expect(result.statusDamageByPool.health).toBeCloseTo(3.75, 10);
        expect(result.remainingPools.health).toBeCloseTo(16 - 1 - 3.75, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps a twelve-type status roll correlated with the next capped direct hit", () => {
        const statusTypes = [
            "impact", "puncture", "slash", "heat", "cold", "electricity",
            "toxin", "blast", "radiation", "gas", "corrosive", "void",
        ] as const;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { true: 1 },
            health: 2.075,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            directDamagePerStatusBonus: 0.1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: Object.fromEntries(statusTypes.map((type) => [type, 1])),
            statusRollsPerAttack: 0.5,
            // Blast's expiry is outside the 1.1-second encounter window.
            blastStackHitDamagePerProc: 1,
            attackIntervalSeconds: 1,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1.1,
        });

        // The first hit leaves 1.075 Health. A status roll occurs with 50%
        // probability; if it does, any one of the twelve statuses boosts the
        // second hit from 1 to 1.1, capped at 1.075. Otherwise the second hit
        // deals 1. Expected total direct damage is 1 + (0.5 * 1.075 + 0.5).
        for (const type of statusTypes) {
            expect(result.statusApplicationsByType[type] ?? 0).toBeCloseTo(1 / 12, 10);
        }
        expect(result.directDamageByPool.health).toBeCloseTo(2.0375, 10);
        expect(result.statusDamageByPool.health).toBe(0);
        expect(result.remainingPools.health).toBeCloseTo(0.0375, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps fractional projectile count and DoT crit seeds in the same history", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 25,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            statusProcWeightsByType: { slash: 1, radiation: 1 },
            statusRollsPerAttack: 3,
            dotDamagePerAttackByType: { slash: 24 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // The event fires one projectile half the time and two the other half.
        // Their exact source-seed histories score 3.75 and 3.125 first-tick
        // damage respectively, for 55/16 overall. The aggregate fallback scored
        // 4.1015625 because it detached crit seeds from projectile presence.
        expect(result.statusApplicationsByType.slash).toBeCloseTo(1.5, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(1.5, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(55 / 16, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps seven-roll projectile Slash crit seeds within the vector outcome budget", () => {
        const projectileCount = 2;
        const rollsPerProjectile = 7;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 25,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            statusProcWeightsByType: { slash: 1, radiation: 1 },
            statusRollsPerAttack: projectileCount * rollsPerProjectile,
            dotDamagePerAttackByType: { slash: 24 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        const binomialCoefficient = (trials: number, selected: number) => {
            let coefficient = 1;
            for (let index = 1; index <= selected; index++) {
                coefficient = coefficient * (trials - index + 1) / index;
            }
            return coefficient;
        };
        let zeroCritTickDamage = 0;
        let oneCritTickDamage = 0;
        for (let firstSlashProcs = 0; firstSlashProcs <= rollsPerProjectile; firstSlashProcs++) {
            const firstProbability = binomialCoefficient(rollsPerProjectile, firstSlashProcs) /
                (2 ** rollsPerProjectile);
            for (let secondSlashProcs = 0; secondSlashProcs <= rollsPerProjectile; secondSlashProcs++) {
                const secondProbability = binomialCoefficient(rollsPerProjectile, secondSlashProcs) /
                    (2 ** rollsPerProjectile);
                zeroCritTickDamage += firstProbability * secondProbability *
                    Math.min(15, 2 * (firstSlashProcs + secondSlashProcs));
                oneCritTickDamage += firstProbability * secondProbability *
                    Math.min(5, 6 * firstSlashProcs + 2 * secondSlashProcs);
            }
        }
        // Two noncritical hits leave 15 Health; each Slash proc's first tick is
        // 2 damage after normalizing its 1x seed against the 2x mean. With one
        // critical hit, its normalized 3x seed deals 6 and the other deals 2;
        // the target has 5 Health left. Two critical hits kill before the tick.
        const exactFirstTickDamage = 0.25 * zeroCritTickDamage + 0.5 * oneCritTickDamage;
        const exactDirectDamage = 0.25 * 10 + 0.5 * 20 + 0.25 * 25;

        expect(zeroCritTickDamage).toBeCloseTo(12.928955078125, 12);
        expect(oneCritTickDamage).toBeCloseTo(4.99713134765625, 12);
        expect(exactFirstTickDamage).toBeCloseTo(5.730804443359375, 12);
        expect(result.directDamageByPool.health).toBeCloseTo(exactDirectDamage, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(7, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(7, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(exactFirstTickDamage, 10);
    });

    it("keeps seven-roll Slash crit seeds exact for fractional projectile counts", () => {
        const rollsPerProjectile = 7;
        const evaluate = (projectileCount: number) => simulateExpectedWeaponEncounter({
            damageByType: { impact: 5 },
            health: 25,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { slash: 1, radiation: 1 },
            statusRollsPerAttack: projectileCount * rollsPerProjectile,
            dotDamagePerAttackByType: { slash: 24 },
            dotDamagePerApplicationByType: { slash: 24 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });
        const exactOracle = (projectileCount: number) => {
            let directDamage = 0;
            let firstTickDamage = 0;
            const criticalOutcomeProbability = 1 / (2 ** projectileCount);
            for (let criticalMask = 0; criticalMask < 2 ** projectileCount; criticalMask++) {
                const criticalCount = Array.from(
                    { length: projectileCount },
                    (_, index) => Number((criticalMask & (1 << index)) !== 0),
                );
                const rawDirectDamage = criticalCount.reduce(
                    (sum, isCritical) => sum + 5 * (isCritical ? 3 : 1),
                    0,
                );
                const remainingHealth = Math.max(0, 25 - rawDirectDamage);
                directDamage += criticalOutcomeProbability * Math.min(25, rawDirectDamage);
                const enumerateStatusCounts = (projectileIndex: number, probability: number, tickDamage: number) => {
                    if (projectileIndex >= projectileCount) {
                        firstTickDamage += criticalOutcomeProbability * probability *
                            Math.min(remainingHealth, tickDamage);
                        return;
                    }
                    for (let slashProcs = 0; slashProcs <= rollsPerProjectile; slashProcs++) {
                        const binomial = (() => {
                            let coefficient = 1;
                            for (let index = 1; index <= slashProcs; index++) {
                                coefficient = coefficient * (rollsPerProjectile - index + 1) / index;
                            }
                            return coefficient / (2 ** rollsPerProjectile);
                        })();
                        const normalizedCritSeed = criticalCount[projectileIndex] === 1 ? 1.5 : 0.5;
                        enumerateStatusCounts(
                            projectileIndex + 1,
                            probability * binomial,
                            tickDamage + slashProcs * (24 / 6) * normalizedCritSeed,
                        );
                    }
                };
                enumerateStatusCounts(0, 1, 0);
            }
            return { directDamage, firstTickDamage };
        };

        const floorOracle = exactOracle(1);
        const ceilingOracle = exactOracle(2);
        const fractionalOracle = {
            directDamage: (floorOracle.directDamage + ceilingOracle.directDamage) / 2,
            firstTickDamage: (floorOracle.firstTickDamage + ceilingOracle.firstTickDamage) / 2,
        };
        const result = evaluate(1.5);

        expect(floorOracle.firstTickDamage).toBeCloseTo(8.3515625, 12);
        expect(ceilingOracle.firstTickDamage).toBeCloseTo(5.730804443359375, 12);
        expect(fractionalOracle.firstTickDamage).toBeCloseTo(7.0411834716796875, 12);
        expect(result.directDamageByPool.health).toBeCloseTo(fractionalOracle.directDamage, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(fractionalOracle.firstTickDamage, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(5.25, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(5.25, 10);
    });

    it("matches exact floor and ceiling pool-conditioned projectile histories", () => {
        const evaluate = (expectedProjectiles: number, statusRollsPerAttack: number) =>
            simulateExpectedWeaponEncounter({
                damageByType: { impact: 100 },
                health: 10_000,
                shields: 125,
                overguard: 0,
                armor: 0,
                faction: "",
                critChance: 0.5,
                critMultiplier: 3,
                expectedProjectiles,
                expectedDamageMultiplier: expectedProjectiles,
                statusProcWeightsByType: { slash: 1, magnetic: 1 },
                statusRollsPerAttack,
                dotDamagePerAttackByType: { slash: 100 },
                dotDamagePerApplicationByType: { slash: 100 },
                attackIntervalSeconds: 10,
                attackCountLimit: 1,
                maxAttacks: 1,
                maxDurationSeconds: 1.1,
            });
        const fractional = evaluate(1.5, 1.5);
        const floor = evaluate(1, 1);
        const ceiling = evaluate(2, 2);
        const expectedFromIntegerBranches = (floorValue: number, ceilingValue: number) =>
            (floorValue + ceilingValue) / 2;

        // The one-projectile case averages 0.75 Slash applications and 12.5
        // first-tick Health damage; the two-projectile case averages 2 and
        // 100/3. A true 1.5-projectile event is their equal-probability mix.
        expect(floor.statusApplicationsByType.slash).toBeCloseTo(0.75, 10);
        expect(ceiling.statusApplicationsByType.slash).toBeCloseTo(2, 10);
        expect(floor.statusDamageByPool.health).toBeCloseTo(12.5, 10);
        expect(ceiling.statusDamageByPool.health).toBeCloseTo(100 / 3, 10);
        expect(fractional.statusApplicationsByType.slash).toBeCloseTo(1.375, 10);
        expect(fractional.statusDamageByPool.health).toBeCloseTo(275 / 12, 10);
        expect(fractional.statusApplicationsByType.slash).toBeCloseTo(
            expectedFromIntegerBranches(floor.statusApplicationsByType.slash ?? 0, ceiling.statusApplicationsByType.slash ?? 0),
            10,
        );
        expect(fractional.statusDamageByPool.health).toBeCloseTo(
            expectedFromIntegerBranches(floor.statusDamageByPool.health, ceiling.statusDamageByPool.health),
            10,
        );
        expect(fractional.directDamageByPool.shields).toBeCloseTo(
            expectedFromIntegerBranches(floor.directDamageByPool.shields, ceiling.directDamageByPool.shields),
            10,
        );
    });

    it("reuses DoT history slots after an event's final tick", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 16,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            statusProcWeightsByType: { slash: 1 },
            statusRollsPerAttack: 0.75,
            dotDamagePerAttackByType: { slash: 7.5 },
            dotDamagePerApplicationByType: { slash: 10 },
            statusDurationMultiplier: 1 / 6,
            attackIntervalSeconds: 2,
            maxAttacks: 3,
            maxDurationSeconds: 5,
        });

        // One Slash tick lands per attack at t=1, 3, and 5 seconds. Each
        // attack independently applies a 10-damage proc with 75% probability.
        // Exact histories leave 1.09375 expected Health; averaging the third
        // event to 7.5 damage before the 6-Health cap overstates its damage.
        expect(result.attacks).toBe(3);
        expect(result.statusDamageByPool.health).toBeCloseTo(14.90625, 8);
        expect(result.remainingPools.health).toBeCloseTo(1.09375, 8);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("uses the Wiki Auto-Spool rate ramp for finite target timing", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 4,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            autoSpoolCadenceRule: testAutoSpoolCadence,
            infiniteAmmoActive: true,
            maxAttacks: 4,
            maxDurationSeconds: 10,
        });

        // Four hits land at 0, 4/3, 7/3, and 10/3 seconds after the
        // first immediate hit, with rate capped once the third shot is fired.
        expect(result.timeToKillSeconds).toBeCloseTo(10 / 3, 8);

        const directSequence = simulateDirectAttackSequence({
            damageByType: { impact: 1 },
            health: 4,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            autoSpoolCadenceRule: testAutoSpoolCadence,
        });
        expect(directSequence.attacksToKill).toBe(4);
        expect(directSequence.timeToKillSeconds).toBeCloseTo(10 / 3, 8);
    });

    it("refreshes direct-hit reload buffs before the next reload and respects a half-open window", () => {
        const baseInput = {
            damageByType: { impact: 5 },
            health: 15,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.25,
            shotsPerMagazine: 1,
            reloadDurationSeconds: 1.7,
            maxDurationSeconds: 10,
        };
        const directHitReloadSpeedRule = {
            durationSeconds: 5,
            reloadDurationSeconds: 0.68,
        };
        const baseline = simulateExpectedWeaponEncounter(baseInput);
        const refreshed = simulateExpectedWeaponEncounter({
            ...baseInput,
            directHitReloadSpeedRule,
        });
        const fixedWindow = simulateExpectedWeaponEncounter({
            ...baseInput,
            directHitReloadSpeedRule,
            maxDurationSeconds: 2,
            stopAtSeconds: 2,
        });
        const directSequence = simulateDirectAttackSequence({
            ...baseInput,
            directHitReloadSpeedRule,
        });

        expect(baseline.timeToKillSeconds).toBeCloseTo(3.9, 10);
        expect(refreshed.timeToKillSeconds).toBeCloseTo(1.86, 10);
        expect(fixedWindow.attacks).toBe(3);
        expect(fixedWindow.timeToKillSeconds).toBeCloseTo(1.86, 10);
        expect(directSequence.attacksToKill).toBe(3);
        expect(directSequence.timeToKillSeconds).toBeCloseTo(1.86, 10);
    });

    it("applies a direct-hit reload buff after a burst", () => {
        const input = {
            damageByType: { impact: 1 }, health: 4, shields: 0, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: 0.5, shotsPerMagazine: 3,
            reloadDurationSeconds: 2, burstCount: 3, burstCycleRate: 2, burstDelaySeconds: 0.1,
            directHitReloadSpeedRule: { durationSeconds: 0.6, reloadDurationSeconds: 0.5 },
        };
        // Shots land at 0, 0.1 and 0.2. Reload begins at 0.7 while
        // the last hit's buff is active, so the fourth shot lands at 1.2.
        expect(simulateExpectedWeaponEncounter(input).timeToKillSeconds).toBeCloseTo(1.2, 10);
        expect(simulateDirectAttackSequence(input).timeToKillSeconds).toBeCloseTo(1.2, 10);
    });

    it("applies reload buffs to Auto-Spool while preserving the spool reset", () => {
        const input = {
            damageByType: { impact: 1 }, health: 4, shields: 0, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: 1, shotsPerMagazine: 2,
            reloadDurationSeconds: 1, autoSpoolCadenceRule: testAutoSpoolCadence,
            directHitReloadSpeedRule: { durationSeconds: 1.5, reloadDurationSeconds: 0.25 },
        };
        // Each magazine starts with a 4/3s interval and a 1s interval
        // before reload. The last hit refreshes the buff for the reload.
        const expectedTime = 2 * (4 / 3) + 1 + 0.25;
        expect(simulateExpectedWeaponEncounter(input).timeToKillSeconds).toBeCloseTo(expectedTime, 10);
        expect(simulateDirectAttackSequence(input).timeToKillSeconds).toBeCloseTo(expectedTime, 10);
    });

    it("uses the shortened idle time when a damage ramp survives reload", () => {
        const input = {
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: 0.5, shotsPerMagazine: 1,
            reloadDurationSeconds: 2, maxAttacks: 2, attackCountLimit: 2,
            damageRampRule: {
                minimumDamageMultiplier: 0.2, rampToFullSeconds: 1,
                idleBeforeDecaySeconds: 0, decayToMinimumSeconds: 1,
            },
            directHitReloadSpeedRule: { durationSeconds: 1, reloadDurationSeconds: 0.25 },
        };
        // The first hit starts at 0.2. The short reload leaves it at the
        // minimum, followed by 0.5s of firing, giving a 0.6 second hit.
        expect(simulateExpectedWeaponEncounter(input).directDamageByPool.health).toBeCloseTo(80, 10);
        expect(simulateDirectAttackSequence(input).damageByPool.health).toBeCloseTo(80, 10);
    });

    it("keeps repeated shortened reloads on the fixed-window clock", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 100_000, shields: 0, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: 0.1, shotsPerMagazine: 1, reloadDurationSeconds: 0.2,
            directHitReloadSpeedRule: { durationSeconds: 1, reloadDurationSeconds: 0.1 },
            attackWindowSeconds: 200, stopAtSeconds: 200,
        });
        // One shot every 0.2s, including the first shot at zero.
        expect(result.attacks).toBe(1000);
        expect(result.directDamageByPool.health).toBe(1000);
    });

    it("excludes a long-run reload cycle at the exact window endpoint", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 100_000, shields: 0, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: 0.07, shotsPerMagazine: 1, reloadDurationSeconds: 2,
            directHitReloadSpeedRule: { durationSeconds: 1, reloadDurationSeconds: 1.3 },
            attackWindowSeconds: 137, stopAtSeconds: 137,
        });
        // 100 cycles of 0.07s firing time plus 1.3s reload.
        expect(result.attacks).toBe(100);
    });

    it("checks reload buff expiration at the reload start", () => {
        const input = {
            damageByType: { impact: 1 }, health: 2, shields: 0, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: 1, shotsPerMagazine: 1, reloadDurationSeconds: 2,
        };
        const time = (durationSeconds: number) => simulateExpectedWeaponEncounter({
            ...input, directHitReloadSpeedRule: { durationSeconds, reloadDurationSeconds: 0.5 },
        }).timeToKillSeconds;
        expect(time(1)).toBeCloseTo(3, 10);
        expect(time(1 + 5e-10)).toBeCloseTo(1.5, 10);
    });

    it("scales Auto-Spool intervals with modded fire rate and resets the ramp after reload", () => {
        const doubledRate = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 4,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.5,
            autoSpoolCadenceRule: testAutoSpoolCadence,
            infiniteAmmoActive: true,
            maxAttacks: 4,
            maxDurationSeconds: 10,
        });
        expect(doubledRate.timeToKillSeconds).toBeCloseTo(5 / 3, 8);

        const reloaded = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 4,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            autoSpoolCadenceRule: testAutoSpoolCadence,
            shotsPerMagazine: 2,
            reloadDurationSeconds: 1,
            maxAttacks: 4,
            maxDurationSeconds: 10,
        });
        expect(reloaded.timeToKillSeconds).toBeCloseTo(14 / 3, 8);
    });

    it("evolves Kohmak pellet damage and per-pellet status through the finite sequence", () => {
        const directSequence = simulateDirectAttackSequence({
            damageByType: { impact: 10 },
            health: 150,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 5,
            expectedDamageMultiplier: 5,
            attackIntervalSeconds: 0.2,
            autoSpoolCadenceRule: kohmakAutoSpoolCadence,
            autoSpoolShotSequenceRule: kohmakShotSequence,
            shotsPerMagazine: 25,
            reloadDurationSeconds: 2,
        });

        expect(directSequence.attacksToKill).toBe(5);
        expect(directSequence.damageByPool.health).toBeCloseTo(150, 8);
        expect(directSequence.timeToKillSeconds).toBeCloseTo(
            1 / (5 * 0.52) + 1 / (5 * 0.84) + 1 / 5 + 1 / 5,
            8,
        );

        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 1_000_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 5,
            expectedDamageMultiplier: 5,
            attackIntervalSeconds: 0.2,
            autoSpoolCadenceRule: kohmakAutoSpoolCadence,
            autoSpoolShotSequenceRule: kohmakShotSequence,
            shotsPerMagazine: 25,
            statusProcWeightsByType: { slash: 1 },
            statusRollsPerAttack: 0.69,
            attackCountLimit: 5,
            maxAttacks: 5,
            maxDurationSeconds: 10,
        });

        // One pellet begins at 69% status; by five pellets each has 13.8%.
        // Both yield the same 0.69 expected status applications per attack.
        expect(encounter.attacks).toBe(5);
        expect(encounter.statusApplicationsByType.slash).toBeCloseTo(5 * 0.69, 8);
    });

    it("applies Galvanized direct damage from statuses created by earlier multishot instances", () => {
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 3,
            expectedDamageMultiplier: 3,
            attackIntervalSeconds: 1,
            shotsPerMagazine: 3,
            reloadDurationSeconds: 0,
            statusProcWeightsByType: { impact: 100 },
            statusRollsPerAttack: 3,
            directDamagePerStatusBonus: 0.8,
            attackCountLimit: 1,
            maxDurationSeconds: 1,
        });

        // With two Galvanized stacks, the first pellet applies Impact for
        // later pellets: 100 + 180 + 180. Status procs from a hit never boost
        // that same hit.
        expect(encounter.directDamageByPool.health).toBeCloseTo(460, 8);

        const mixedStatuses = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 3,
            expectedDamageMultiplier: 3,
            attackIntervalSeconds: 1,
            shotsPerMagazine: 3,
            reloadDurationSeconds: 0,
            statusProcWeightsByType: { impact: 50, puncture: 50 },
            statusRollsPerAttack: 3,
            directDamagePerStatusBonus: 0.8,
            attackCountLimit: 1,
            maxDurationSeconds: 1,
        });

        // With two equally likely status types, later-pellet presence is
        // expected at one type on hit two and 1.5 types on hit three.
        expect(mixedStatuses.directDamageByPool.health).toBeCloseTo(500, 8);
    });

    it.each(["toxin", "true"] as const)(
        "branches same-volley %s damage through Health while Impact consumes Shields",
        (bypassType) => {
            const damageByType = { impact: 100, [bypassType]: 100 };
            const encounter = simulateExpectedWeaponEncounter({
                damageByType,
                rawDamageByType: damageByType,
                baseDamageTotal: 200,
                health: 210,
                shields: 150,
                overguard: 0,
                armor: 0,
                faction: "",
                expectedProjectiles: 2,
                expectedDamageMultiplier: 2,
                attackIntervalSeconds: 1,
                shotsPerMagazine: 2,
                reloadDurationSeconds: 0,
                statusProcWeightsByType: { radiation: 1 },
                statusRollsPerAttack: 1,
                directDamagePerStatusBonus: 1,
                attackCountLimit: 2,
                maxAttacks: 2,
                maxDurationSeconds: 2,
            });

            // Each pellet's bypass damage reaches Health while Impact consumes
            // Shields. A first-pellet Radiation proc doubles pellet two and kills
            // immediately in half of outcomes; other branches die next attack.
            expect(encounter.timeToKillSeconds).toBeCloseTo(0.5, 10);
            expect(encounter.directDamageByPool.shields).toBeCloseTo(150, 10);
            expect(encounter.directDamageByPool.health).toBeCloseTo(210, 10);
        },
    );

    it("keeps proc-time DoT inheritance separate from the rejected tick-time diagnostic", () => {
        const input = {
            damageByType: { impact: 1 },
            dotDamagePerAttackByType: { slash: 60 },
            dotDamagePerApplicationByType: { slash: 60 },
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            directDamagePerStatusBonus: 0.4,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 7,
        } as const;

        const production = simulateExpectedWeaponEncounter(input);
        const procTimeSnapshot = simulateExpectedWeaponEncounter({
            ...input,
            diagnosticStatusProcsInheritDirectDamagePerStatusBonusAtApplication: true,
        });
        const tickTimeSnapshot = simulateExpectedWeaponEncounter({
            ...input,
            diagnosticStatusTicksInheritDirectDamagePerStatusBonus: true,
        });

        // The first proc is applied before Slash exists (60 damage). The second
        // attack sees Slash and snapshots 1.4x (84 damage). Tick-time scaling
        // incorrectly retroactively boosts both already-created proc streams.
        expect(production.statusDamageByPool.health).toBeCloseTo(120, 8);
        expect(procTimeSnapshot.statusDamageByPool.health).toBeCloseTo(144, 8);
        expect(tickTimeSnapshot.statusDamageByPool.health).toBeCloseTo(168, 8);
    });

    it("carries expected Tau vulnerability between sequential multishot instances", () => {
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 3,
            expectedDamageMultiplier: 3,
            attackIntervalSeconds: 1,
            shotsPerMagazine: 3,
            reloadDurationSeconds: 0,
            statusProcWeightsByType: { impact: 50, tau: 50 },
            statusRollsPerAttack: 3,
            directDamagePerStatusBonus: 1,
            attackCountLimit: 1,
            maxDurationSeconds: 1,
        });

        // Each projectile begins with one status roll. Expected Tau stacks of
        // 0.5 and then 1 increase later Impact presence to 51.25% and 52.5%.
        // Tau is excluded from Galvanized counts and does not amplify itself.
        expect(encounter.directDamageByPool.health).toBeCloseTo(425.625, 8);
        expect(encounter.statusApplicationsByType.tau).toBeCloseTo(1.5, 8);
        expect(encounter.statusApplicationsByType.impact).toBeCloseTo(1.575, 8);

        const tauOnly = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            attackIntervalSeconds: 1,
            statusProcWeightsByType: { tau: 100 },
            statusRollsPerAttack: 2,
            directDamagePerStatusBonus: 1,
            attackCountLimit: 1,
            maxDurationSeconds: 1,
        });
        expect(tauOnly.directDamageByPool.health).toBeCloseTo(200, 8);
        expect(tauOnly.statusApplicationsByType.tau).toBeCloseTo(2, 8);
    });

    it("keeps multi-projectile Tau and Slash proc histories joint through a capped tick", () => {
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            rawDamageByType: { impact: 1 },
            baseDamageTotal: 1,
            dotDamagePerAttackByType: { slash: 900 },
            dotDamagePerApplicationByType: { slash: 900 },
            health: 50,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 3,
            expectedDamageMultiplier: 3,
            statusProcWeightsByType: { tau: 1, slash: 1 },
            statusRollsPerAttack: 3,
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        // Each projectile has one baseline status roll. A Tau proc adds one
        // stack for later projectiles only; each stack adds another 10%
        // Slash-eligible chance roll. The expected Slash count remains 1.575,
        // while exact sequencing gives a 0.106875 chance of no Slash. The
        // first tick is capped by 47 remaining Health, so it deals
        // (1 - 0.106875) * 47 = 41.976875 expected damage.
        expect(encounter.statusApplicationsByType.tau).toBeCloseTo(1.5, 10);
        expect(encounter.statusApplicationsByType.slash).toBeCloseTo(1.575, 10);
        expect(encounter.statusDamageByPool.health).toBeCloseTo(41.976875, 8);
        expect(encounter.remainingPools.health).toBeCloseTo(5.023125, 8);
    });

    it("treats a selected external Tau status as one maintained vulnerability stack", () => {
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            externalStatusTypes: ["tau"],
            statusProcWeightsByType: { impact: 100 },
            statusRollsPerAttack: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        expect(encounter.statusApplicationsByType.impact).toBeCloseTo(1.1, 8);
    });

    it("activates Burning Hate after a qualifying hit and boosts only later procs", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            dotDamagePerAttackByType: { slash: 60 },
            dotDamagePerApplicationByType: { slash: 60 },
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            targetStatusDamageVulnerabilityBonus: 1.2,
            initialHeatStatusPresenceProbability: 1,
            maxAttacks: 2,
            maxDurationSeconds: 7,
        });

        // The first hit activates the debuff, but its own Slash proc stays at 60.
        // The second attack's proc is created after activation and contributes 132.
        expect(result.statusDamageByPool.health).toBeCloseTo(192, 8);
    });

    it("does not retroactively amplify DoT ticks from a proc applied before Burning Hate activated", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            dotDamagePerAttackByType: { slash: 60 },
            dotDamagePerApplicationByType: { slash: 60 },
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            targetStatusDamageVulnerabilityBonus: 1.2,
            initialHeatStatusPresenceProbability: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        // The only tick is the first unamplified tick of the proc created by the
        // same hit that activated the vulnerability.
        expect(result.statusDamageByPool.health).toBeCloseTo(10, 8);
    });

    it("activates Burning Hate when a Heat tick damages a Heat-afflicted target", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 2,
            targetStatusDamageVulnerabilityBonus: 1.2,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
            heatDotTickDamagePerProc: 10,
            maxAttacks: 2,
            maxDurationSeconds: 2,
        });

        // The first Heat seed ticks for 10 at t=1 and activates the debuff.
        // The t=2 Heat proc adds a 22-damage seed to the shared next tick.
        expect(result.statusDamageByPool.health).toBeCloseTo(42, 8);
    });

    it("uses external first-source Heat inheritance until expiry, then starts a weapon-owned Heat group", () => {
        const inherited = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 7,
            initialHeatStatusPresenceProbability: 1,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
            heatDotTickDamagePerProc: 10,
            heatDotAccumulatorDamagePerTick: 1,
            heatDotTickDamagePerProcWhenExternallyInherited: 40,
            heatDotAccumulatorDamagePerTickWhenExternallyInherited: 2,
            maxAttacks: 2,
            maxDurationSeconds: 8,
        });
        const partialExternalSource = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            initialHeatStatusPresenceProbability: 0.5,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
            heatDotTickDamagePerProc: 10,
            heatDotAccumulatorDamagePerTick: 1,
            heatDotTickDamagePerProcWhenExternallyInherited: 40,
            heatDotAccumulatorDamagePerTickWhenExternallyInherited: 2,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        // Six ticks use the external first-source bonuses (42 each); after the
        // initial Heat status expires, the next source starts a normal 10+1 tick.
        expect(inherited.statusDamageByPool.health).toBeCloseTo(263, 8);
        expect(partialExternalSource.statusDamageByPool.health).toBeCloseTo(26.5, 8);
    });

    it("does not inherit an external Heat source after its actual expiry", () => {
        const input = {
            damageByType: { impact: 1 }, health: 10_000, shields: 0, overguard: 0,
            armor: 0, faction: "", attackIntervalSeconds: 1, maxAttacks: 1,
            initialHeatStatusPresenceProbability: 1,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
            heatDotTickDamagePerProc: 10, heatDotAccumulatorDamagePerTick: 1,
            heatDotTickDamagePerProcWhenExternallyInherited: 40,
            heatDotAccumulatorDamagePerTickWhenExternallyInherited: 2,
            maxDurationSeconds: 13,
        };
        const atExpiry = simulateExpectedWeaponEncounter({ ...input, initialAttackDelaySeconds: 6 });
        const afterExpiry = simulateExpectedWeaponEncounter({ ...input, initialAttackDelaySeconds: 6 + 5e-10 });
        expect(atExpiry.statusDamageByPool.health).toBeCloseTo(6 * 42, 8);
        expect(afterExpiry.statusDamageByPool.health).toBeCloseTo(6 * 11, 8);
    });

    it("requires both Burning Hate and a Heat status, and keeps the vulnerability after Heat expires", () => {
        const base = {
            damageByType: { impact: 1 },
            dotDamagePerAttackByType: { slash: 60 },
            dotDamagePerApplicationByType: { slash: 60 },
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            maxAttacks: 2,
            maxDurationSeconds: 13,
        } as const;
        const noHeat = simulateExpectedWeaponEncounter({
            ...base,
            attackIntervalSeconds: 1,
            targetStatusDamageVulnerabilityBonus: 1.2,
            maxAttacks: 1,
            maxDurationSeconds: 6,
        });
        const noBurningHate = simulateExpectedWeaponEncounter({
            ...base,
            attackIntervalSeconds: 1,
            initialHeatStatusPresenceProbability: 1,
            maxAttacks: 1,
            maxDurationSeconds: 6,
        });
        const afterHeatExpires = simulateExpectedWeaponEncounter({
            ...base,
            attackIntervalSeconds: 7,
            targetStatusDamageVulnerabilityBonus: 1.2,
            initialHeatStatusPresenceProbability: 1,
        });

        expect(noHeat.statusDamageByPool.health).toBeCloseTo(60, 8);
        expect(noBurningHate.statusDamageByPool.health).toBeCloseTo(60, 8);
        expect(afterHeatExpires.statusDamageByPool.health).toBeCloseTo(192, 8);
    });

    it("caps initial custom armor before applying percentage strips", () => {
        const input = {
            damageByType: { impact: 1_000 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 3_000,
            faction: "",
        };
        const stripped = calculateDirectDamageToInitialPools({ ...input, armorDamageReductionMultiplier: 0.5 });
        const strippedSequence = simulateDirectAttackSequence({
            ...input, armorDamageReductionMultiplier: 0.5, attackIntervalSeconds: 1, attackCountLimit: 1,
        });
        // 2700 initial armor, then 50% strip, gives 1350 armor.
        expect(stripped.uncappedDamageByPool.health).toBeCloseTo(1_000 * (1 - 0.9 * Math.sqrt(0.5)), 10);
        expect(strippedSequence.damageByPool.health).toBeCloseTo(stripped.uncappedDamageByPool.health, 10);
        const encounter = simulateExpectedWeaponEncounter({ ...input, attackIntervalSeconds: 1, maxAttacks: 1 });
        const sequence = simulateDirectAttackSequence({ ...input, attackIntervalSeconds: 1, attackCountLimit: 1 });
        expect(encounter.directDamageByPool.health).toBeCloseTo(100, 10);
        expect(sequence.damageByPool.health).toBeCloseTo(100, 10);
        expect(encounter.remainingArmorAfterBaseStrip).toBe(2_700);
        expect(sequence.remainingArmorAfterBaseStrip).toBe(2_700);
    });

    it("strips persistent base armor on each Impact hit before percentage strips", () => {
        const sequence = simulateDirectAttackSequence({
            damageByType: { impact: 2_000 },
            health: 1_500,
            shields: 0,
            overguard: 0,
            armor: 1_000,
            armorDamageReductionMultiplier: 0.5,
            baseArmorValue: 100,
            armorLevelMultiplier: 10,
            shatteringImpactBaseArmorPerHit: 6,
            faction: "",
            attackIntervalSeconds: 0.1,
        });
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 2_000 },
            health: 1_500,
            shields: 0,
            overguard: 0,
            armor: 1_000,
            baseArmorValue: 100,
            armorLevelMultiplier: 10,
            shatteringImpactBaseArmorPerHit: 6,
            faction: "",
            attackIntervalSeconds: 0.1,
            maxAttacks: 10,
        });

        expect(sequence.attacksToKill).toBe(2);
        expect(sequence.remainingArmorAfterBaseStrip).toBe(880);
        expect(encounter.attacks).toBe(2);
        expect(encounter.remainingArmorAfterBaseStrip).toBe(880);
        expect(encounter.statusApplicationsByType.impact ?? 0).toBe(0);
    });

    it("does not strip armor when the qualifying hit has no Impact damage", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { puncture: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 1_000,
            baseArmorValue: 100,
            armorLevelMultiplier: 10,
            shatteringImpactBaseArmorPerHit: 6,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
        });

        expect(result.remainingArmorAfterBaseStrip).toBe(1_000);
    });

    it("includes noncritical-hit procs in an initial-pool damage estimate", () => {
        const result = calculateDirectDamageToInitialPools({
            damageByType: { impact: 100 },
            health: 2_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            nonCriticalHitDamageProcs: [{ chance: 0.5, damageBonus: 20 }],
        });

        expect(result.uncappedDamageByPool.health).toBeCloseTo(1_100, 8);
    });

    it("keeps more than six noncritical proc outcomes exact at a Health cap", () => {
        const procCount = 7;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 30,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            nonCriticalHitDamageProcs: Array.from({ length: procCount }, () => ({
                chance: 0.5,
                damageBonus: 1,
            })),
            attackIntervalSeconds: 1,
            maxAttacks: 1,
        });

        let exactCappedDamage = 0;
        let binomialCoefficient = 1;
        for (let successfulProcs = 0; successfulProcs <= procCount; successfulProcs++) {
            if (successfulProcs > 0) {
                binomialCoefficient = binomialCoefficient *
                    (procCount - successfulProcs + 1) / successfulProcs;
            }
            exactCappedDamage += binomialCoefficient / (2 ** procCount) *
                Math.min(30, 10 * (2 ** successfulProcs));
        }

        expect(exactCappedDamage).toBeCloseTo(29.296875, 12);
        expect(result.directDamageByPool.health).toBeCloseTo(exactCappedDamage, 10);
        expect(result.remainingPools.health).toBeCloseTo(30 - exactCappedDamage, 10);
    });

    it("preserves noncritical proc outcomes in finite encounter scoring", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            nonCriticalHitDamageProcs: [{ chance: 0.5, damageBonus: 20 }],
            attackIntervalSeconds: 1,
            maxAttacks: 1,
        });

        expect(result.timeToKillSeconds).toBeNull();
        expect(result.directDamageByPool.health).toBeCloseTo(600, 8);
        expect(result.remainingPools.health).toBeCloseTo(500, 8);
    });

    it("includes initial charge before the first event in both finite sequence paths", () => {
        const input = {
            damageByType: { impact: 100 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            initialAttackDelaySeconds: 0.5,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
        };

        const encounter = simulateExpectedWeaponEncounter(input);
        const directSequence = simulateDirectAttackSequence(input);

        expect(encounter.attacks).toBe(1);
        expect(encounter.timeToKillSeconds).toBeCloseTo(0.5, 10);
        expect(directSequence.attacksToKill).toBe(1);
        expect(directSequence.timeToKillSeconds).toBeCloseTo(0.5, 10);

        const excludedAtWindowEndpoint = simulateExpectedWeaponEncounter({
            ...input,
            stopAtSeconds: 0.5,
            maxDurationSeconds: 0.5,
        });
        expect(excludedAtWindowEndpoint.attacks).toBe(0);
        expect(excludedAtWindowEndpoint.damagePerSecond).toBe(0);
    });

    it("ramps timed hit-triggered damage after qualifying attacks instead of granting it on the first hit", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 320 },
            rawDamageByType: { impact: 320 },
            baseDamageTotal: 320,
            health: 1_920,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.1,
            timedConditionalDamageStacks: [{
                trigger: "onNonCriticalNoStatusHit",
                durationSeconds: 10,
                maxStacks: 3,
                damageBonusPerStack: 4,
                qualifyingHitGroupProbability: 1,
                initialStacks: 0,
                steadyStateStacks: 3,
            }],
            maxAttacks: 10,
        });

        expect(result.attacks).toBe(2);
        expect(result.timeToKillSeconds).toBeCloseTo(0.1, 8);
        expect(result.directDamageByPool.health).toBeCloseTo(1_920, 8);
    });

    it("decays timed hit-triggered damage one stack at each full idle duration", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 320 },
            rawDamageByType: { impact: 320 },
            baseDamageTotal: 320,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 10,
            timedConditionalDamageStacks: [{
                trigger: "onNonCriticalNoStatusHit",
                durationSeconds: 10,
                maxStacks: 3,
                damageBonusPerStack: 4,
                qualifyingHitGroupProbability: 0,
                initialStacks: 2,
                steadyStateStacks: 2,
            }],
            maxAttacks: 3,
            maxDurationSeconds: 25,
        });

        expect(result.attacks).toBe(3);
        expect(result.timeToKillSeconds).toBeNull();
        expect(result.directDamageByPool.health).toBeCloseTo(4_800, 8);
    });

    it("decays timed damage stacks at the actual deadline", () => {
        const input = {
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0,
            armor: 0, faction: "", attackIntervalSeconds: 10, maxAttacks: 2,
            timedConditionalDamageStacks: [{
                trigger: "onNonCriticalNoStatusHit" as const, durationSeconds: 10,
                maxStacks: 3, damageBonusPerStack: 1, qualifyingHitGroupProbability: 0,
                initialStacks: 2, steadyStateStacks: 2,
            }],
        };
        expect(simulateExpectedWeaponEncounter({ ...input, attackIntervalSeconds: 10 - 5e-10 })
            .directDamageByPool.health).toBe(600);
        expect(simulateExpectedWeaponEncounter(input).directDamageByPool.health).toBe(500);
    });

    it("uses expected qualifying-group probability when ramping timed hit stacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 320 },
            rawDamageByType: { impact: 320 },
            baseDamageTotal: 320,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.1,
            timedConditionalDamageStacks: [{
                trigger: "onNonCriticalNoStatusHit",
                durationSeconds: 10,
                maxStacks: 3,
                damageBonusPerStack: 4,
                qualifyingHitGroupProbability: 0.5,
                initialStacks: 0,
                steadyStateStacks: 2,
            }],
            maxAttacks: 3,
        });

        // Expected bonuses are 0, half a stack, then one stack before each hit.
        expect(result.directDamageByPool.health).toBeCloseTo(2_880, 8);
    });

    it("applies Condition Overload only from statuses active before each hit and scales proc seeds", () => {
        const direct = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 0,
            shields: 10_000,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            shotsPerMagazine: 10,
            conditionOverloadDamagePerStatusBonus: 0.8,
            forcedStatusApplicationsPerAttackByType: { viral: 1 },
            maxAttacks: 2,
            maxDurationSeconds: 2,
        });
        expect(direct.directDamageByPool.shields).toBeCloseTo(280, 8);

        const slash = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            shotsPerMagazine: 10,
            conditionOverloadDamagePerStatusBonus: 0.8,
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            dotDamagePerAttackByType: { slash: 20 },
            dotDamagePerApplicationByType: { slash: 10 },
            dotSeedDamagePerApplicationByType: { slash: 10 },
            dotAccumulatorDamagePerApplicationByType: { slash: 0 },
            maxAttacks: 2,
            maxDurationSeconds: 8,
        });
        expect(slash.statusDamageByPool.health).toBeCloseTo(28, 6);
    });

    it("uses externally maintained Condition Overload types before every attack", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 0,
            shields: 10_000,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            shotsPerMagazine: 10,
            conditionOverloadDamagePerStatusBonus: 0.8,
            externalConditionOverloadStatusTypeCount: 2,
            forcedStatusApplicationsPerAttackByType: { viral: 1 },
            maxAttacks: 2,
            maxDurationSeconds: 2,
        });

        // First hit: 2 externally maintained types. Second hit: those plus
        // the Viral status applied by the first hit. The current hit cannot
        // count its own newly applied proc.
        expect(result.directDamageByPool.shields).toBeCloseTo(600, 8);
    });

    it("uses named external statuses for Condition Overload and Galvanized bonuses without double-counting Lifted and Knockdown", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 0,
            shields: 10_000,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            shotsPerMagazine: 10,
            conditionOverloadDamagePerStatusBonus: 0.8,
            directDamagePerStatusBonus: 0.4,
            externalStatusTypes: ["viral", "tau", "lifted", "knockdown"],
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        // Viral + Tau + one of Lifted/Knockdown count for CO; only Viral and
        // the unique utility state count for the direct-hit Galvanized bonus.
        expect(result.directDamageByPool.shields).toBeCloseTo(420, 8);
    });

    it("weights damage by the time each active pool takes to deplete", () => {
        const shares = { overguard: 0, shields: 0.6, health: 0.4 };
        const multiplier = effectiveDamageProgressMultiplier(shares, {
            shields: 1,
            health: 4.25,
        });

        expect(multiplier).toBeCloseTo(1 / (0.6 + 0.4 / 4.25), 12);
    });

    it("lets Toxin skip Shields while still accounting for Overguard", () => {
        const shares = { overguard: 0.2, shields: 0.4, health: 0.4 };
        const multipliers = { overguard: 1, shields: 1, health: 4.25 };

        const ordinaryDamage = effectiveDamageProgressMultiplier(shares, multipliers);
        const toxinDamage = effectiveDamageProgressMultiplier(shares, multipliers, ["shields"]);

        expect(ordinaryDamage).toBeCloseTo(1 / (0.2 + 0.4 + 0.4 / 4.25), 12);
        expect(toxinDamage).toBeCloseTo(1 / (0.2 + 0.4 / 4.25), 12);
        expect(toxinDamage).toBeLessThan(1 / (0.4 / 4.25));
    });

    it("does not award damage progress through a resistant pool with no outgoing damage", () => {
        expect(effectiveDamageProgressMultiplier(
            { overguard: 0, shields: 0, health: 1 },
            { health: 0 },
        )).toBe(0);
        expect(effectiveDamageProgressMultiplier(
            { overguard: 0, shields: 0, health: 0 },
            { health: 1 },
        )).toBe(0);
    });
});

describe("single-attack damage against the target's current pools", () => {
    it("uses the Wiki headshot and critical-headshot profile in direct and finite damage", () => {
        const hitLocation = {
            headshotRate: 1,
            headshotMultiplier: 3,
            criticalHeadshotMultiplier: 2,
            canHeadshot: true,
        } as const;
        const direct = calculateDirectDamageToInitialPools({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            hitLocation,
        });
        const sequence = simulateDirectAttackSequence({
            damageByType: { impact: 100 },
            health: 1_500,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            hitLocation,
            attackIntervalSeconds: 1,
        });
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_500,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            hitLocation,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 2,
        });

        // Wiki critical-headshot formula: 3 × (1 + 0.5 × (2 × 2 − 1)) = 7.5×.
        expect(direct.uncappedDamageByPool.health).toBeCloseTo(750, 10);
        expect(sequence.attacksToKill).toBe(2);
        expect(sequence.timeToKillSeconds).toBeCloseTo(1, 10);
        expect(encounter.attacks).toBe(2);
        expect(encounter.timeToKillSeconds).toBeNull();
        expect(encounter.directDamageByPool.health).toBeCloseTo(1_275, 10);
        expect(encounter.remainingPools.health).toBeCloseTo(225, 10);
    });

    it("routes ordinary damage to shields and Toxin/True to health while shields remain", () => {
        const result = calculateDirectDamageToInitialPools({
            damageByType: { impact: 10, toxin: 10, true: 5 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "Corpus",
        });

        expect(result.activePool).toBe("shields-and-health");
        expect(result.damageByPool).toEqual({ overguard: 0, shields: 10, health: 15 });
    });

    it("applies Damage 3.0 faction modifiers and armor to Health by damage type", () => {
        const unarmored = calculateDirectDamageToInitialPools({
            damageByType: { impact: 10, slash: 10 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "Grineer",
        });
        const armored = calculateDirectDamageToInitialPools({
            damageByType: { impact: 10, slash: 10 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 2700,
            faction: "Grineer",
        });

        expect(unarmored.damageByPool.health).toBe(25);
        // At 2700 armor, 10% survives; the one-damage-per-type floor applies
        // after the Grineer Impact modifier and armor reduction.
        expect(armored.damageByPool.health).toBeCloseTo(2.5, 12);
    });

    it("applies current faction vulnerabilities to typed damage on every defense pool", () => {
        const magneticToCorpusShields = calculateDirectDamageToInitialPools({
            damageByType: { magnetic: 10 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "Corpus",
        });
        const magneticToCorpusOverguard = calculateDirectDamageToInitialPools({
            damageByType: { magnetic: 10 },
            health: 100,
            shields: 0,
            overguard: 100,
            armor: 0,
            faction: "Corpus",
        });
        const heatProcToInfestedShields = calculateStatusTickToTargetPools(
            { faction: "Infested", armor: 0 },
            { overguard: 0, shields: 100, health: 100 },
            "heat",
            10,
        );
        const heatProcToInfestedOverguard = calculateStatusTickToTargetPools(
            { faction: "Infested", armor: 0 },
            { overguard: 100, shields: 0, health: 100 },
            "heat",
            10,
        );

        // Update 36 made faction resistances/vulnerabilities independent of
        // the old health-type table and says they universally affect that faction.
        expect(magneticToCorpusShields.damageByPool.shields).toBe(15);
        expect(magneticToCorpusOverguard.damageByPool.overguard).toBe(15);
        expect(heatProcToInfestedShields.shields).toBe(15);
        expect(heatProcToInfestedOverguard.overguard).toBe(15);
    });

    it("keeps Toxin behind Overguard and applies Void's 50% Overguard vulnerability", () => {
        const result = calculateDirectDamageToInitialPools({
            damageByType: { impact: 10, toxin: 20, void: 10 },
            health: 100,
            shields: 100,
            overguard: 100,
            armor: 2700,
            faction: "Grineer",
        });

        expect(result.activePool).toBe("overguard");
        expect(result.damageByPool).toEqual({ overguard: 50, shields: 0, health: 0 });
    });

    it("applies typed faction vulnerabilities to Shields while keeping Health amplification separate", () => {
        const shielded = calculateDirectDamageToInitialPools({
            damageByType: { impact: 10, toxin: 10 },
            health: 5,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "Grineer",
            viralHealthDamageBonus: 1,
            magneticDefenseDamageBonus: 1,
            expectedHitDamageMultiplier: 2,
            expectedProjectiles: 2,
        });

        expect(shielded.uncappedDamageByPool).toEqual({ overguard: 0, shields: 120, health: 80 });
        expect(shielded.damageByPool).toEqual({ overguard: 0, shields: 100, health: 5 });
        expect(shielded.totalDamage).toBe(105);
    });

    it("separates actual projectile count from unique extra-projectile damage", () => {
        const result = calculateDirectDamageToInitialPools({
            damageByType: { impact: 100 },
            health: 1_600,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1.2,
            expectedDamageMultiplier: 1.308,
        });

        expect(result.uncappedDamageByPool.health).toBeCloseTo(130.8, 12);
    });

    it("adds a one-projectile damage bonus once per attack in direct and finite calculations", () => {
        const direct = calculateDirectDamageToInitialPools({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            singleProjectileDamageBonus: 0.4,
        });
        expect(direct.uncappedDamageByPool.health).toBeCloseTo(240, 12);

        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            singleProjectileDamageBonus: 0.4,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
        });
        expect(encounter.directDamageByPool.health).toBeCloseTo(240, 12);
    });

    it("uses the first-tick minimum and advances the ramp in a direct attack sequence", () => {
        const initialHit = calculateDirectDamageToInitialPools({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            damageRampRule: phantasmaRamp,
        });
        const sequence = simulateDirectAttackSequence({
            damageByType: { impact: 100 },
            health: 50,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            damageRampRule: phantasmaRamp,
            attackIntervalSeconds: 1 / 12,
            shotsPerMagazine: 22,
            reloadDurationSeconds: 0.5,
        });

        expect(initialHit.uncappedDamageByPool.health).toBe(15);
        expect(sequence.attacksToKill).toBe(3);
        expect(sequence.timeToKillSeconds).toBeCloseTo(2 / 12, 12);
        expect(sequence.damageByPool.health).toBe(50);
    });

    it("ramps direct hits and per-attack Heat seeds while leaving the tick accumulator unchanged", () => {
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            damageRampRule: phantasmaRamp,
            attackIntervalSeconds: 1 / 12,
            shotsPerMagazine: 22,
            reloadDurationSeconds: 0.5,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            dotDamagePerAttackByType: { heat: 10 },
            dotDamagePerApplicationByType: { heat: 10 },
            heatDotTickDamagePerProc: 10,
            heatDotAccumulatorDamagePerTick: 2,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
        });

        expect(encounter.directDamageByPool.health).toBeCloseTo(1.5, 12);
        expect(encounter.statusDamageByPool.health).toBeCloseTo(3.5, 12);
        expect(encounter.statusApplicationsByType.heat).toBe(1);
    });

    it("supports a target that does not allow Toxin to bypass Shields", () => {
        const result = calculateDirectDamageToInitialPools({
            damageByType: { toxin: 10 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "Corpus",
            toxinBypassesShields: false,
        });

        expect(result.damageByPool).toEqual({ overguard: 0, shields: 10, health: 0 });
    });

    it("depletes Overguard before Shields and Health across separate attacks", () => {
        const result = simulateDirectAttackSequence({
            damageByType: { impact: 10, toxin: 10 },
            health: 20,
            shields: 20,
            overguard: 15,
            armor: 0,
            faction: "Corpus",
            attackIntervalSeconds: 0.5,
            shotsPerMagazine: 2,
            reloadDurationSeconds: 1,
        });

        expect(result.attacksToKill).toBe(3);
        expect(result.timeToKillSeconds).toBe(2);
        expect(result.damageByPool).toEqual({ overguard: 15, shields: 20, health: 20 });
        expect(result.remainingPools).toEqual({ overguard: 0, shields: 0, health: 0 });
    });

    it("spends combo after each Heavy Attack and rebuilds Initial Combo at 40 points per second", () => {
        const result = simulateDirectAttackSequence({
            damageByType: { impact: 500 },
            health: 900,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedHitDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            heavyAttackCombo: {
                startingPoints: 80,
                startingMultiplier: 5,
                pointsPerTier: 20,
                maxMultiplier: 12,
                heavyAttackEfficiency: 0,
                initialComboPoints: 80,
                startingCritChance: 0,
                critChancePerTier: 0,
                critDamageMultiplier: 2,
            },
        });

        // First Heavy Attack is 5x; after spending all 80 points, one second
        // restores 40 Initial Combo points, giving the next hits 3x damage.
        expect(result.attacksToKill).toBe(3);
        expect(result.timeToKillSeconds).toBe(2);
        expect(result.damageByPool.health).toBe(900);
        expect(result.comboMultiplierAtStart).toBe(5);
        expect(result.comboMultiplierAtKill).toBe(3);
    });

    it("applies Heavy Attack Efficiency before Initial Combo regenerates", () => {
        const result = simulateDirectAttackSequence({
            damageByType: { impact: 500 },
            health: 900,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedHitDamageMultiplier: 1.5,
            attackIntervalSeconds: 1,
            heavyAttackCombo: {
                startingPoints: 80,
                startingMultiplier: 5,
                pointsPerTier: 20,
                maxMultiplier: 12,
                heavyAttackEfficiency: 0.4,
                initialComboPoints: 80,
                startingCritChance: 0.5,
                critChancePerTier: 0,
                critDamageMultiplier: 2,
            },
        });

        // 32 points are retained, then 40 are restored over one second: 72
        // points start the second attack at the 4x tier.
        expect(result.attacksToKill).toBe(2);
        expect(result.comboMultiplierAtStart).toBe(5);
        expect(result.comboMultiplierAtKill).toBe(4);
    });

    it("does not regenerate combo-built points above the Initial Combo baseline", () => {
        const result = simulateDirectAttackSequence({
            damageByType: { impact: 500 },
            health: 700,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedHitDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            heavyAttackCombo: {
                startingPoints: 80,
                startingMultiplier: 5,
                pointsPerTier: 20,
                maxMultiplier: 12,
                heavyAttackEfficiency: 0,
                initialComboPoints: 0,
                startingCritChance: 0,
                critChancePerTier: 0,
                critDamageMultiplier: 2,
            },
        });

        expect(result.attacksToKill).toBe(3);
        expect(result.comboMultiplierAtKill).toBe(1);
    });

    it("updates combo-scaled critical chance as Heavy Attacks consume tiers", () => {
        const result = simulateDirectAttackSequence({
            damageByType: { impact: 500 },
            health: 1_600,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedHitDamageMultiplier: 1.5,
            attackIntervalSeconds: 1,
            heavyAttackCombo: {
                startingPoints: 80,
                startingMultiplier: 5,
                pointsPerTier: 20,
                maxMultiplier: 12,
                heavyAttackEfficiency: 0,
                initialComboPoints: 80,
                startingCritChance: 0.5,
                critChancePerTier: 0.1,
                critDamageMultiplier: 2,
            },
        });

        // First attack deals 750 at 5x combo crit expectation. Later hits
        // recover to 3x and deal 390, so four hits are needed for 1,600 Health.
        expect(result.attacksToKill).toBe(4);
        expect(result.damageByPool.health).toBe(1_600);
        expect(result.comboMultiplierAtKill).toBe(3);
    });

    it("keeps an ammo-efficiency-expanded magazine together before inserting a reload", () => {
        const result = simulateDirectAttackSequence({
            damageByType: { impact: 1 },
            health: 11,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            shotsPerMagazine: 10,
            reloadDurationSeconds: 2,
        });

        expect(result.attacksToKill).toBe(11);
        // The eleventh shot follows ten full-ammo-efficiency shots and one reload.
        expect(result.timeToKillSeconds).toBe(12);
    });

    it("lets bypass damage kill Health before the Shield pool is depleted", () => {
        const result = simulateDirectAttackSequence({
            damageByType: { impact: 10, toxin: 10 },
            health: 15,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "Corpus",
            attackIntervalSeconds: 0.25,
        });

        expect(result.attacksToKill).toBe(2);
        expect(result.timeToKillSeconds).toBe(0.25);
        expect(result.damageByPool).toEqual({ overguard: 0, shields: 20, health: 15 });
        expect(result.remainingPools).toEqual({ overguard: 0, shields: 80, health: 0 });
    });

    it("reports an unreachable direct-hit kill when a required pool receives no damage", () => {
        const result = simulateDirectAttackSequence({
            damageByType: { impact: 0 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "Corpus",
            attackIntervalSeconds: 0.5,
        });

        expect(result.attacksToKill).toBeNull();
        expect(result.timeToKillSeconds).toBeNull();
        expect(result.remainingPools.health).toBe(100);
    });
});

describe("finite expected-value weapon encounters", () => {
    it("keeps distinct hit multipliers at a large pool threshold", () => {
        const result = calculateDirectDamageToInitialPools({
            damageByType: { impact: 1e13 }, health: 1e13 + 5, shields: 0, overguard: 0, armor: 0, faction: "",
            hitDamageMultiplierOutcomes: [
                { multiplier: 1, probability: 0.5 },
                { multiplier: 1 + 1e-12, probability: 0.5 },
            ],
            includePoolDamageOutcomes: true,
        });
        // The two equally likely hits leave 5 or 0 Health respectively.
        expect(result.damageByPool.health).toBe(1e13 + 2.5);
        expect(result.poolBreakProbability.health).toBe(0.5);
    });
    it("matches mixed-pool Viral and Slash histories across nine attacks", () => {
        let exactDirect = 0;
        let exactStatus = 0;
        const outcomes: number[] = [];
        const enumerate = (probability: number) => {
            if (outcomes.length < 9) {
                for (const [outcome, chance] of [[0, 0.5], [1, 0.25], [2, 0.25]]) {
                    outcomes.push(outcome);
                    enumerate(probability * chance);
                    outcomes.pop();
                }
                return;
            }
            const events: Array<{ time: number; attack: boolean; outcome: number }> = [];
            outcomes.forEach((outcome, index) => {
                const time = index * 0.25;
                events.push({ time, attack: true, outcome });
                if (outcome === 1) {
                    for (let tick = 1; tick <= 6; tick++) events.push({ time: time + tick, attack: false, outcome });
                }
            });
            events.sort((left, right) => left.time - right.time || Number(right.attack) - Number(left.attack));
            let overguard = 2;
            let shields = 3;
            let health = 1_000;
            const viralExpiries: number[] = [];
            for (const event of events) {
                const viralStacks = viralExpiries.filter((expiry) =>
                    event.attack ? expiry > event.time : expiry >= event.time,
                ).length;
                const damage = overguard > 0 || shields > 0 || viralStacks === 0
                    ? 1 : 2 + 0.25 * (Math.min(10, viralStacks) - 1);
                if (overguard > 0) overguard = Math.max(0, overguard - damage);
                else if (shields > 0) shields = Math.max(0, shields - damage);
                else health = Math.max(0, health - damage);
                if (event.attack && event.outcome === 2) viralExpiries.push(event.time + 6);
                if (event.attack) exactDirect += damage * probability;
                else exactStatus += damage * probability;
            }
        };
        enumerate(1);
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 1_000, shields: 3, overguard: 2,
            armor: 0, faction: "", expectedProjectiles: 1, expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, viral: 1 }, statusRollsPerAttack: 0.5,
            attackIntervalSeconds: 0.25, maxAttacks: 9, maxDurationSeconds: 8.01,
            dotDamagePerAttackByType: { slash: 3 }, dotDamagePerApplicationByType: { slash: 6 },
        });
        expect(result.directDamageByPool.overguard + result.directDamageByPool.shields +
            result.directDamageByPool.health).toBeCloseTo(exactDirect, 9);
        expect(result.statusDamageByPool.overguard + result.statusDamageByPool.shields +
            result.statusDamageByPool.health).toBeCloseTo(exactStatus, 9);
    }, 30_000);
    it("preserves distinct large pools in a direct-only multishot volley", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 10_000_000_000_000,
            shields: 10_000_000_000_000, overguard: 10_000_000_000_000,
            armor: 0, faction: "", critChance: 0.5, critMultiplier: 2,
            expectedProjectiles: 2, expectedDamageMultiplier: 2,
            attackIntervalSeconds: 1, maxAttacks: 1,
        });
        expect(result.directDamageByPool.overguard).toBeCloseTo(3, 12);
        expect(result.remainingPools.overguard).toBe(9_999_999_999_997);
    });
    it("preserves large Shield pools within a sequential status volley", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 100,
            shields: 10_000_000_000_000,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { corrosive: 1 },
            statusRollsPerAttack: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
        });

        expect(result.directDamageByPool.shields).toBeCloseTo(3, 12);
        expect(result.remainingPools.shields).toBe(9_999_999_999_997);
    });
    it("preserves large Health pools within a sequential Viral volley", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 10_000_000_000_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { viral: 1 },
            statusRollsPerAttack: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
        });

        // The first projectile averages 1.5 damage and applies Viral.
        // The second averages 3 damage against the same target.
        expect(result.directDamageByPool.health).toBeCloseTo(4.5, 12);
        expect(result.remainingPools.health).toBe(9_999_999_999_995.5);
    });
    it("uses damage-weighted projectiles for hits while retaining actual count for status rolls", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            expectedProjectiles: 1.2,
            expectedDamageMultiplier: 1.308,
            statusProcWeightsByType: { impact: 100 },
            statusRollsPerAttack: 1.2,
        });

        expect(result.directDamageByPool.health).toBeCloseTo(130.8, 12);
        expect(result.statusApplicationsByType.impact).toBeCloseTo(1.2, 12);
    });

    it("applies a unique non-damage status after the hit for later per-status damage", () => {
        const base = {
            damageByType: { impact: 100 },
            health: 240,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 2,
            directDamagePerStatusBonus: 0.4,
        } as const;

        const withMicrowave = simulateExpectedWeaponEncounter({
            ...base,
            uniqueStatusProcsPerAttack: ["microwave"],
        });
        const withoutMicrowave = simulateExpectedWeaponEncounter(base);

        expect(withMicrowave.timeToKillSeconds).toBe(1);
        expect(withMicrowave.directDamageByPool.health).toBeCloseTo(240, 12);
        expect(withoutMicrowave.timeToKillSeconds).toBeNull();
        expect(withoutMicrowave.directDamageByPool.health).toBeCloseTo(200, 12);
    });

    it.each([
        ["slash", 1],
        ["heat", 1],
        ["electricity", 0],
        ["toxin", 1],
        ["gas", 0],
    ] as const)("schedules %s DoT from its current first tick", (type, expectedFirstTick) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            dotDamagePerAttackByType: { [type]: 6 },
        });

        expect(result.attacks).toBe(1);
        expect(result.timeToKillSeconds).toBe(expectedFirstTick);
        expect(result.statusDamageByPool.health).toBe(1);
    });

    it("keeps distinct small hit outcomes on a large health pool", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 1e12,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 1,
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            maxDurationSeconds: 3,
        });
        // Three independent 1/2-damage hits have mean 4.5. Pool keys must
        // distinguish the one-point outcomes even on a large target.
        expect(result.directDamageByPool.health).toBeCloseTo(4.5, 10);
        expect(result.remainingPools.health).toBe(1e12 - 4.5);
    });

    it("keeps distinct pending DoT seeds at a large health threshold", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 1e13 + 1, shields: 0, overguard: 0, armor: 0, faction: "",
            expectedProjectiles: 1, attackIntervalSeconds: 2, maxAttacks: 1, maxDurationSeconds: 1,
            trackProjectileDotCritStatus: true,
            statusProcWeightsByType: { slash: 1 }, statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 6e13 }, dotDamagePerApplicationByType: { slash: 6e13 },
            hitDamageMultiplierOutcomes: [
                { multiplier: 1, probability: 0.5, dotDamageMultiplierByType: { slash: 1 } },
                { multiplier: 1, probability: 0.5, dotDamageMultiplierByType: { slash: 1 + 1e-12 } },
            ],
        });
        // The lower seed leaves about 5 Health while the higher seed kills.
        expect(result.remainingPools.health).toBeCloseTo(2.5, 1);
    });

    it("keeps a probabilistic DoT proc cohort attached to its target-death history", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 5,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 6,
            forcedStatusApplicationsPerAttackByType: { slash: 0.5 },
            dotDamagePerAttackByType: { slash: 60 },
            dotDamagePerApplicationByType: { slash: 60 },
        });

        // Half the histories receive a Slash proc. Its first 10-damage tick
        // kills that half at t=1; the no-proc histories retain all 5 Health.
        // Applying the 5 expected damage as a guaranteed tick would kill all
        // histories and understate the remaining target pool.
        expect(result.timeToKillSeconds).toBeNull();
        expect(result.statusDamageByPool.health).toBeCloseTo(2.5, 12);
        expect(result.remainingPools.health).toBeCloseTo(2.5, 12);
    });

    it("keeps two independent Bernoulli DoT cohorts with target-death histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 10,
            maxAttacks: 2,
            maxDurationSeconds: 16,
            forcedStatusApplicationsPerAttackByType: { slash: 0.5 },
            dotDamagePerAttackByType: { slash: 60 },
            dotDamagePerApplicationByType: { slash: 60 },
        });

        // Each proc deals 60 damage over its lifetime. Two independent 50%
        // cohorts leave 100 / 40 / 0 Health for proc counts 0 / 1 / 2.
        // Expected damage is .25*0 + .5*60 + .25*100 = 55.
        expect(result.attacks).toBe(2);
        expect(result.statusDamageByPool.health).toBeCloseTo(55, 12);
        expect(result.remainingPools.health).toBeCloseTo(45, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps a bounded two-proc DoT count distribution with target-death histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 150,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            statusProcWeightsByType: { slash: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            dotDamagePerAttackByType: { slash: 600 },
            dotDamagePerApplicationByType: { slash: 600 },
        });

        // Two projectiles each have a 50% chance to proc Slash. Their first
        // ticks deal 0 / 100 / 150 capped damage for 0 / 1 / 2 procs.
        // E[damage] = .25*0 + .5*100 + .25*150 = 87.5.
        expect(result.statusDamageByPool.health).toBeCloseTo(87.5, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("handles fractional status rolls and fractional multishot in DoT count histories", () => {
        const simulate = (expectedProjectiles: number, statusRollsPerAttack: number) =>
            simulateExpectedWeaponEncounter({
                damageByType: {},
                health: 150,
                shields: 0,
                overguard: 0,
                armor: 0,
                faction: "",
                expectedProjectiles,
                statusProcWeightsByType: { slash: 1 },
                statusRollsPerAttack,
                attackIntervalSeconds: 10,
                maxAttacks: 1,
                maxDurationSeconds: 1,
                dotDamagePerAttackByType: { slash: 900 },
                dotDamagePerApplicationByType: { slash: 600 },
            });
        const fractionalStatusRoll = simulate(1, 1.5);
        const fractionalProjectile = simulate(1.5, 1.5);

        // Each case yields one proc for half the histories and two for half.
        // The first tick is 100 per proc, capped at the target's 150 Health.
        expect(fractionalStatusRoll.statusDamageByPool.health).toBeCloseTo(125, 12);
        expect(fractionalProjectile.statusDamageByPool.health).toBeCloseTo(125, 12);
    });

    it("keeps a fractional multishot projectile shared between direct damage and its DoT proc history", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 23,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            statusProcWeightsByType: { slash: 1 },
            statusRollsPerAttack: 1.5,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            dotDamagePerAttackByType: { slash: 18 },
            dotDamagePerApplicationByType: { slash: 12 },
        });

        // The attack has either one projectile and one proc, or two projectiles
        // and two procs. Their first ticks deal 2 damage against 13 or 3 Health,
        // respectively, so the exact expectation is .5*2 + .5*3 = 2.5.
        // Independent marginal branches incorrectly allow mismatched 1/2 counts.
        expect(result.directDamageByPool.health).toBeCloseTo(15, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(2.5, 12);
        expect(result.remainingPools.health).toBeCloseTo(5.5, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps mutually exclusive fractional-multishot DoT types on the same projectile-count branch", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 22,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            statusProcWeightsByType: { slash: 1, toxin: 1 },
            statusRollsPerAttack: 1.5,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            dotDamagePerAttackByType: { slash: 18, toxin: 18 },
            dotDamagePerApplicationByType: { slash: 12, toxin: 12 },
        });

        // One projectile produces one of the two DoTs and leaves 12 Health;
        // two projectiles produce two mutually exclusive weighted procs and
        // leave 2 Health. Their first ticks contribute 2 and 2 capped damage,
        // giving 2 expected damage; independent marginals return 2.5.
        expect(result.directDamageByPool.health).toBeCloseTo(15, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(2, 12);
        expect(result.remainingPools.health).toBeCloseTo(5, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps alternative Slash and Toxin proc histories mutually exclusive", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 7,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            statusProcWeightsByType: { slash: 1, toxin: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            dotDamagePerAttackByType: { slash: 60, toxin: 12 },
            dotDamagePerApplicationByType: { slash: 60, toxin: 12 },
        });

        // One weighted status roll chooses Slash or Toxin. At the first tick,
        // the Slash history deals 7 capped damage and kills; the Toxin history
        // deals 2 and leaves 5 Health. The exact expected damage is therefore
        // 4.5, with 2.5 expected Health remaining across both histories.
        expect(result.statusDamageByPool.health).toBeCloseTo(4.5, 12);
        expect(result.remainingPools.health).toBeCloseTo(2.5, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("preserves weighted DoT type counts across multiple projectiles", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 10,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            statusProcWeightsByType: { slash: 1, toxin: 1 },
            statusRollsPerAttack: 2,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            dotDamagePerAttackByType: { slash: 120, toxin: 24 },
            dotDamagePerApplicationByType: { slash: 60, toxin: 12 },
        });

        // Two projectiles produce Slash/Toxin count vectors (2,0), (1,1),
        // and (0,2) with probabilities 0.25/0.5/0.25. The first two histories
        // kill the target; the all-Toxin history deals 4 and leaves 6 Health.
        expect(result.statusDamageByPool.health).toBeCloseTo(8.5, 12);
        expect(result.remainingPools.health).toBeCloseTo(1.5, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps three-projectile Slash and Toxin vectors exact through Health capping and death", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 10,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 3,
            expectedDamageMultiplier: 3,
            statusProcWeightsByType: { slash: 1, toxin: 1 },
            statusRollsPerAttack: 3,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            dotDamagePerAttackByType: { slash: 36, toxin: 18 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12 },
        });

        // Each projectile applies Slash or Toxin with equal probability, so
        // Slash count k is Binomial(3, 0.5) and Toxin count is 3-k. Their
        // first ticks deal 4k + 2(3-k) damage against 10 Health, producing
        // expected damage 8.75 and expected remaining Health 1.25. Histories
        // with k >= 2 kill; mean-count fallback instead deals 9 and kills none.
        expect(result.statusDamageByPool.health).toBeCloseTo(8.75, 12);
        expect(result.remainingPools.health).toBeCloseTo(1.25, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps four-projectile Slash and Toxin vectors exact through Health capping and death", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 12,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 4,
            expectedDamageMultiplier: 4,
            statusProcWeightsByType: { slash: 1, toxin: 1 },
            statusRollsPerAttack: 4,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            dotDamagePerAttackByType: { slash: 48, toxin: 24 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12 },
        });

        // Four independent projectiles choose Slash or Toxin equally. The
        // first ticks deal 4 damage per Slash and 2 per Toxin proc. Against
        // 12 Health, histories with at least two Slash procs kill (11/16),
        // while Health remaining averages 0.75.
        expect(result.statusDamageByPool.health).toBeCloseTo(11.25, 12);
        expect(result.remainingPools.health).toBeCloseTo(0.75, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps three simultaneous DoT types exact through Health capping and death", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 6,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { slash: 1, toxin: 1, electricity: 1 },
            statusRollsPerAttack: 2,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            dotDamagePerAttackByType: { slash: 48, toxin: 24, electricity: 12 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12, electricity: 6 },
        });

        // Two projectiles choose among three equally weighted DoT types.
        // The six unordered count vectors have probabilities 1/9 for each
        // double type and 2/9 for each mixed pair. First ticks deal 4 Slash,
        // 2 Toxin, and 1 Electricity damage per proc. Electricity ticks
        // again at t=1, when the Slash/Toxin first ticks also land. Against
        // 6 Health, exact capped damage is 46/9 and remaining Health is 8/9.
        expect(result.statusDamageByPool.health).toBeCloseTo(46 / 9, 12);
        expect(result.remainingPools.health).toBeCloseTo(8 / 9, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps overlapping three-type DoT cohorts exact across two attacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 10,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, toxin: 1, electricity: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 2,
            maxAttacks: 2,
            maxDurationSeconds: 3,
            dotDamagePerAttackByType: { slash: 48, toxin: 24, electricity: 12 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12, electricity: 6 },
        });

        // Each attack independently selects one of the three status types.
        // By t=3, the first cohort has dealt 12/6/4 damage for Slash/Toxin/
        // Electricity, while the second has dealt 4/2/2. Capping each of the
        // nine equally likely ordered pairs at 10 Health gives 76/9 damage.
        // The first cohort is still active when attack two arrives at t=2.
        expect(result.attacks).toBe(2);
        expect(result.statusDamageByPool.health).toBeCloseTo(76 / 9, 12);
        expect(result.remainingPools.health).toBeCloseTo(14 / 9, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps three overlapping three-type DoT cohorts exact through Health capping", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 16,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, toxin: 1, electricity: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 2,
            maxAttacks: 3,
            maxDurationSeconds: 4,
            dotDamagePerAttackByType: { slash: 48, toxin: 24, electricity: 12 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12, electricity: 6 },
        });

        // By t=4, the first two attacks contribute 16/8/5 and 8/4/3 for
        // Slash/Toxin/Electricity. The third contributes 0/0/1 because its
        // Slash/Toxin procs have not ticked yet. Across 27 ordered histories,
        // Health capping gives 356/27 damage and 76/27 Health remaining.
        expect(result.attacks).toBe(3);
        expect(result.statusDamageByPool.health).toBeCloseTo(356 / 27, 12);
        expect(result.remainingPools.health).toBeCloseTo(76 / 27, 12);
    });

    it("keeps four overlapping three-type DoT cohorts exact through Health capping", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 16,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, toxin: 1, electricity: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 1,
            maxAttacks: 4,
            maxDurationSeconds: 3,
            dotDamagePerAttackByType: { slash: 48, toxin: 24, electricity: 12 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12, electricity: 6 },
        });

        // The four attacks contribute by t=3: Slash/Toxin/Electricity values
        // of 12/6/4, 8/4/3, 4/2/2, and 0/0/1. Capping all 81 equally likely
        // ordered histories at 16 Health gives 1124/81 damage and 172/81
        // Health remaining; 39 histories kill the target.
        expect(result.attacks).toBe(4);
        expect(result.statusDamageByPool.health).toBeCloseTo(1124 / 81, 12);
        expect(result.remainingPools.health).toBeCloseTo(172 / 81, 12);
    });

    it("keeps twelve concurrent three-type DoT cohorts separate above 32 packed bits", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 40,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, toxin: 1, electricity: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 0.1,
            maxAttacks: 4,
            maxDurationSeconds: 10,
            dotDamagePerAttackByType: { slash: 48, toxin: 24, electricity: 12 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12, electricity: 6 },
        });

        // Four attacks retain all twelve type slots simultaneously. Each proc
        // deals 24/12/6 total damage for Slash/Toxin/Electricity; capping each
        // of the 81 equally likely type histories at 40 gives 3160/81 damage.
        expect(result.attacks).toBe(4);
        expect(result.statusDamageByPool.health).toBeCloseTo(3160 / 81, 12);
        expect(result.remainingPools.health).toBeCloseTo(80 / 81, 12);
    });

    it("keeps fifteen concurrent three-type DoT cohorts exact across five attacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 40,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, toxin: 1, electricity: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 0.1,
            maxAttacks: 5,
            maxDurationSeconds: 10,
            dotDamagePerAttackByType: { slash: 48, toxin: 24, electricity: 12 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12, electricity: 6 },
        });

        // Five attacks retain all fifteen type slots. Capping each of the 243
        // equally likely proc histories at 40 gives 3230/81 damage and 10/81
        // Health remaining.
        expect(result.attacks).toBe(5);
        expect(result.statusDamageByPool.health).toBeCloseTo(3230 / 81, 12);
        expect(result.remainingPools.health).toBeCloseTo(10 / 81, 12);
    });

    it("keeps eighteen concurrent three-type DoT cohorts exact across six attacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 40,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, toxin: 1, electricity: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 0.1,
            maxAttacks: 6,
            maxDurationSeconds: 10,
            dotDamagePerAttackByType: { slash: 48, toxin: 24, electricity: 12 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12, electricity: 6 },
        });

        // Exhaustive enumeration of the 729 equally likely proc histories
        // leaves only the all-Electricity history alive at 4 Health.
        expect(result.attacks).toBe(6);
        expect(result.statusDamageByPool.health).toBeCloseTo(29156 / 729, 12);
        expect(result.remainingPools.health).toBeCloseTo(4 / 729, 12);
    });

    it("keeps twenty-one concurrent three-type DoT cohorts exact across seven attacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, toxin: 1, electricity: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 0.1,
            maxAttacks: 7,
            maxDurationSeconds: 10,
            dotDamagePerAttackByType: { slash: 48, toxin: 24, electricity: 12 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12, electricity: 6 },
        });

        // Seven attacks create 2,187 equally likely status histories. Exact
        // Health capping leaves 19,814/2,187 Health and applies the remainder
        // as status damage; a mean-field collapse would leave 2 Health.
        expect(result.attacks).toBe(7);
        expect(result.statusDamageByPool.health).toBeCloseTo(198_886 / 2_187, 11);
        expect(result.remainingPools.health).toBeCloseTo(19_814 / 2_187, 11);
    });

    it("keeps twenty-four concurrent three-type DoT cohorts exact across eight attacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { slash: 1, toxin: 1, electricity: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 0.1,
            maxAttacks: 8,
            maxDurationSeconds: 10,
            dotDamagePerAttackByType: { slash: 48, toxin: 24, electricity: 12 },
            dotDamagePerApplicationByType: { slash: 24, toxin: 12, electricity: 6 },
        });

        // The 6,561 ordered status histories remain exact through Health
        // capping; the former 4,096-state bound collapsed during attack eight.
        expect(result.attacks).toBe(8);
        expect(result.statusDamageByPool.health).toBeCloseTo(634_668 / 6_561, 11);
        expect(result.remainingPools.health).toBeCloseTo(21_432 / 6_561, 11);
    });

    it("keeps Viral and Toxin tick histories exact through the ninth attack", () => {
        const attackCount = 9;
        const attackIntervalSeconds = 0.2;
        const toxinAttackTimes: number[] = [];
        const viralAttackTimes: number[] = [];
        let exactStatusDamage = 0;
        let exactCappedStatusDamage = 0;
        let exactToxinApplications = 0;
        let exactViralApplications = 0;

        // Nine attacks create 19,683 mutually exclusive no-proc/Toxin/Viral
        // histories, independently enumerated below and checked with and
        // without a 10-Health per-history cap.
        const enumerateAttack = (attackIndex: number, probability: number) => {
            if (attackIndex >= attackCount) {
                const tickEvents: Array<{ time: number; damage: number }> = [];
                for (const toxinTime of toxinAttackTimes) {
                    for (let tickIndex = 1; tickIndex <= 6; tickIndex++) {
                        const tickTime = toxinTime + tickIndex;
                        const activeViralStacks = viralAttackTimes.filter((viralTime) =>
                            viralTime <= tickTime + 1e-9 && viralTime + 6 >= tickTime - 1e-9,
                        ).length;
                        const viralMultiplier = activeViralStacks > 0
                            ? 2 + 0.25 * (activeViralStacks - 1)
                            : 1;
                        tickEvents.push({ time: tickTime, damage: viralMultiplier });
                    }
                }
                exactStatusDamage += probability * tickEvents.reduce((sum, tick) => sum + tick.damage, 0);
                let remainingHealth = 10;
                let cappedDamage = 0;
                for (const tick of tickEvents.sort((left, right) => left.time - right.time)) {
                    if (remainingHealth <= 0) break;
                    const appliedDamage = Math.min(remainingHealth, tick.damage);
                    cappedDamage += appliedDamage;
                    remainingHealth -= appliedDamage;
                }
                exactCappedStatusDamage += probability * cappedDamage;
                return;
            }

            const attackTime = attackIndex * attackIntervalSeconds;
            enumerateAttack(attackIndex + 1, probability * 0.5);

            toxinAttackTimes.push(attackTime);
            exactToxinApplications += probability * 0.25;
            enumerateAttack(attackIndex + 1, probability * 0.25);
            toxinAttackTimes.pop();

            viralAttackTimes.push(attackTime);
            exactViralApplications += probability * 0.25;
            enumerateAttack(attackIndex + 1, probability * 0.25);
            viralAttackTimes.pop();
        };
        enumerateAttack(0, 1);

        const encounterInput = {
            damageByType: {},
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { toxin: 1, viral: 1 },
            statusRollsPerAttack: 0.5,
            attackIntervalSeconds,
            attackCountLimit: attackCount,
            maxAttacks: attackCount,
            maxDurationSeconds: attackCount * attackIntervalSeconds + 6.01,
            dotDamagePerAttackByType: { toxin: 6 },
            dotDamagePerApplicationByType: { toxin: 6 },
        };
        const uncappedResult = simulateExpectedWeaponEncounter({
            ...encounterInput,
            health: 100_000,
        });
        const cappedResult = simulateExpectedWeaponEncounter({
            ...encounterInput,
            health: 10,
        });

        expect(exactStatusDamage).toBeCloseTo(27.993450164794922, 10);
        expect(exactCappedStatusDamage).toBeCloseTo(9.213996887207031, 10);
        expect(uncappedResult.attacks).toBe(attackCount);
        expect(uncappedResult.statusDamageByPool.health).toBeCloseTo(exactStatusDamage, 10);
        expect(uncappedResult.statusApplicationsByType.toxin).toBeCloseTo(exactToxinApplications, 10);
        expect(uncappedResult.statusApplicationsByType.viral).toBeCloseTo(exactViralApplications, 10);
        expect(uncappedResult.remainingPools.health).toBeCloseTo(100_000 - exactStatusDamage, 10);
        expect(cappedResult.statusDamageByPool.health).toBeCloseTo(exactCappedStatusDamage, 10);
        expect(cappedResult.remainingPools.health).toBeCloseTo(10 - exactCappedStatusDamage, 10);
    }, 30_000);

    it("reuses the bounded history slots for nonoverlapping DoT cohorts", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 10,
            maxAttacks: 5,
            maxDurationSeconds: 46,
            forcedStatusApplicationsPerAttackByType: { slash: 0.5 },
            dotDamagePerAttackByType: { slash: 60 },
            dotDamagePerApplicationByType: { slash: 60 },
        });

        // The six Slash ticks finish before the next attack, so each event's
        // history slot can be reused. With N~Binomial(5, .5), the target takes
        // min(60*N, 100) total damage: 90.625 expected, with 9.375 remaining.
        expect(result.attacks).toBe(5);
        expect(result.statusDamageByPool.health).toBeCloseTo(90.625, 12);
        expect(result.remainingPools.health).toBeCloseTo(9.375, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps DoT proc presence aligned with retained critical-hit defense histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 10,
            shields: 5,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 10,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 2,
            forcedStatusApplicationsPerAttackByType: { electricity: 0.5 },
            dotDamagePerAttackByType: { electricity: 60 },
            dotDamagePerApplicationByType: { electricity: 60 },
        });

        // Normal hits leave four Shields; critical hits break the five-point
        // Shield pool without same-hit spill. Half the histories receive an
        // Electricity proc, whose pulses respect the pool reached in that history.
        expect(result.statusDamageByPool.shields).toBeCloseTo(1, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(5, 12);
        expect(result.remainingPools.shields).toBeCloseTo(1, 12);
        expect(result.remainingPools.health).toBeCloseTo(5, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("does not invent simultaneous DoT procs from exclusive status-roll outcomes", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 8,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 2,
            statusProcWeightsByType: { slash: 1, electricity: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 60, electricity: 60 },
            dotDamagePerApplicationByType: { slash: 60, electricity: 60 },
        });

        // One status roll selects Slash or Electricity. Electricity kills at
        // t=0 and Slash kills at t=1, so expected TTK is 0.5s. The old marginal
        // tick path combined half of each proc stream and returned 1s.
        expect(result.timeToKillSeconds).toBe(0.5);
        expect(result.statusDamageByPool.health).toBeCloseTo(8, 12);
        expect(result.remainingPools.health).toBe(0);
    });

    it.each(["electricity", "gas"] as const)("applies scheduled %s ticks to configured nearby pools", (type) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 6,
            dotDamagePerAttackByType: { [type]: 6 },
            nearbyElectricGasEnemyCount: 2,
        });

        expect(result.timeToKillSeconds).toBeNull();
        expect(result.statusDamageByPool.health).toBeCloseTo(6, 12);
        expect(result.electricGasCollateralEnemyCount).toBe(2);
        expect(result.electricGasCollateralDamageByPool.health).toBeCloseTo(12, 12);
    });

    it("continues Gas cloud collateral ticks after the host target dies", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 6,
            dotDamagePerAttackByType: { gas: 6 },
            nearbyElectricGasEnemyCount: 1,
        });

        expect(result.timeToKillSeconds).toBe(0);
        expect(result.evaluatedDurationSeconds).toBe(0);
        expect(result.electricGasCollateralDamageByPool.health).toBeCloseTo(6, 12);
    });

    it("scales Gas outer-ring collateral by active-stack radius and keeps Electricity inside 3m", () => {
        const simulateGas = (stacks: number, maxDurationSeconds = 6, attackIntervalSeconds = 10, maxAttacks = 1) =>
            simulateExpectedWeaponEncounter({
                damageByType: {},
                health: 100_000,
                shields: 0,
                overguard: 0,
                armor: 0,
                faction: "",
                attackIntervalSeconds,
                maxAttacks,
                maxDurationSeconds,
                dotDamagePerAttackByType: { gas: stacks * 6 },
                dotDamagePerApplicationByType: { gas: 6 },
                expectedStatusApplicationsPerAttackByType: { gas: stacks },
                nearbyGasOuterEnemyCount: 1,
            });

        const oneStack = simulateGas(1);
        const tenStacks = simulateGas(10);
        const growingStacks = simulateGas(1, 0.5, 0.5, 2);

        // One stack makes a 3.3m cloud, covering 7% of a uniform 3–6m annulus.
        expect(oneStack.electricGasCollateralDamageByPool.health).toBeCloseTo(0.42, 10);
        // Ten active stacks reach 6m and cover the configured outer target.
        expect(tenStacks.electricGasCollateralDamageByPool.health).toBeCloseTo(60, 10);
        // The second proc expands the cloud before its immediate tick at t=0.5.
        expect(growingStacks.electricGasCollateralDamageByPool.health).toBeCloseTo(0.07 + (3.6 ** 2 - 3 ** 2) / (6 ** 2 - 3 ** 2), 10);

        const electricityOnly = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 100_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            dotDamagePerAttackByType: { electricity: 6 },
            nearbyGasOuterEnemyCount: 1,
        });
        expect(electricityOnly.electricGasCollateralEnemyCount).toBe(1);
        expect(electricityOnly.electricGasCollateralDamageByPool.health).toBe(0);
    });

    it("applies multiple Electricity stacks as one damage pulse per second", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 100,
            shields: 1,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 6,
            dotDamagePerAttackByType: { electricity: 12 },
            expectedStatusApplicationsPerAttackByType: { electricity: 2 },
            dotDamagePerApplicationByType: { electricity: 6 },
            nearbyElectricGasEnemyCount: 1,
        });

        // Two stacks make one 2-damage pulse per second. Its excess does not
        // spill from the one-point Shield pool during that same pulse.
        expect(result.statusDamageByPool.shields).toBeCloseTo(1, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(10, 12);
        expect(result.electricGasCollateralDamageByPool.shields).toBeCloseTo(1, 12);
        expect(result.electricGasCollateralDamageByPool.health).toBeCloseTo(10, 12);
    });

    it("keeps more than ten Electricity procs on independent timers", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 12,
            maxDurationSeconds: 17,
            dotDamagePerAttackByType: { electricity: 6 },
            dotDamagePerApplicationByType: { electricity: 6 },
            expectedStatusApplicationsPerAttackByType: { electricity: 1 },
            nearbyElectricGasEnemyCount: 1,
        });

        // Each of twelve procs keeps six ticks. Simultaneous ticks are one
        // pulse, but the Wiki's ten-number display limit is not a damage cap.
        expect(result.statusApplicationsByType.electricity).toBeCloseTo(12, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(72, 12);
        expect(result.electricGasCollateralDamageByPool.health).toBeCloseTo(72, 12);
    });

    it("replaces the oldest Gas cloud at ten stacks and cancels its future ticks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.1,
            maxAttacks: 11,
            maxDurationSeconds: 7,
            dotDamagePerAttackByType: { gas: 6 },
            dotDamagePerApplicationByType: { gas: 6 },
            expectedStatusApplicationsPerAttackByType: { gas: 1 },
        });

        // Eleven six-tick clouds would deal 66 damage; the oldest one has
        // already ticked once when the eleventh application replaces it.
        expect(result.statusDamageByPool.health).toBeCloseTo(61, 10);
        expect(result.statusApplicationsByType.gas).toBeCloseTo(11, 10);
    });

    it("schedules only the DoT ticks that land before the target is defeated", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 3,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            dotDamagePerAttackByType: { toxin: 6 },
        });

        expect(result.attacks).toBe(1);
        expect(result.timeToKillSeconds).toBe(3);
        expect(result.directDamageByPool.health).toBe(0);
        expect(result.statusDamageByPool.health).toBe(3);
        expect(result.remainingPools.health).toBe(0);
    });

    it("adds Heat stacks to one tick stream and refreshes all active stack durations", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 2,
            maxAttacks: 2,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
            heatDotTickDamagePerProc: 10,
            heatDotAccumulatorDamagePerTick: 1,
        });

        // The first proc ticks for 11 at t=1. The second arrives before its
        // next tick, adds another seed (while retaining one group accumulator),
        // and refreshes both stacks through t=8.
        expect(result.attacks).toBe(2);
        expect(result.timeToKillSeconds).toBeNull();
        expect(result.statusDamageByPool.health).toBe(158);
    });

    it("weights Heat's shared tick accumulator by the chance that its proc group is active", () => {
        const perAttackPresence = 0.25;
        const expectedPresenceAfterThreeAttacks = 1 - Math.pow(1 - perAttackPresence, 3);
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            statusProcWeightsByType: { heat: 1 },
            statusRollsPerAttack: perAttackPresence,
            attackIntervalSeconds: 0.5,
            maxAttacks: 3,
            maxDurationSeconds: 1,
            heatDotTickDamagePerProc: 0,
            heatDotAccumulatorDamagePerTick: 10,
        });

        expect(result.statusDamageByPool.health).toBeCloseTo(10 * expectedPresenceAfterThreeAttacks, 10);
    });

    it("uses burst shot timing instead of spreading every hit evenly", () => {
        const sequence = simulateDirectAttackSequence({
            damageByType: { impact: 1 },
            health: 4,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1 / (3 / (0.5 + 2 * 0.1)),
            shotsPerMagazine: 10,
            burstCount: 3,
            burstDelaySeconds: 0.1,
            burstCycleRate: 2,
        });
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 4,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1 / (3 / (0.5 + 2 * 0.1)),
            shotsPerMagazine: 10,
            burstCount: 3,
            burstDelaySeconds: 0.1,
            burstCycleRate: 2,
            maxAttacks: 10,
        });

        expect(sequence.attacksToKill).toBe(4);
        expect(sequence.timeToKillSeconds).toBeCloseTo(0.7, 10);
        expect(encounter.attacks).toBe(4);
        expect(encounter.timeToKillSeconds).toBeCloseTo(0.7, 10);
    });

    it("reloads Perigale Prime after four four-shot bursts", () => {
        const attackIntervalSeconds = 1 / (4 / (0.5 + 3 * 0.04));
        const sequence = simulateDirectAttackSequence({
            damageByType: { impact: 1 },
            health: 17,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds,
            shotsPerMagazine: 16,
            reloadDurationSeconds: 3,
            burstCount: 4,
            burstDelaySeconds: 0.04,
            burstCycleRate: 2,
        });
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 17,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds,
            shotsPerMagazine: 16,
            reloadDurationSeconds: 3,
            burstCount: 4,
            burstDelaySeconds: 0.04,
            burstCycleRate: 2,
            maxAttacks: 17,
        });

        // Perigale Prime carries 16 rounds, so four four-shot trigger pulls
        // exhaust the magazine. Its first shot after reloading follows four
        // burst cycles plus the reload.
        expect(sequence.attacksToKill).toBe(17);
        expect(sequence.timeToKillSeconds).toBeCloseTo(4 * 0.62 + 3, 10);
        expect(encounter.attacks).toBe(17);
        expect(encounter.timeToKillSeconds).toBeCloseTo(4 * 0.62 + 3, 10);
    });

    it("stops a finite Incarnon encounter after one source-listed ammo capacity", () => {
        const common = {
            damageByType: { impact: 1 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            shotsPerMagazine: 24,
            attackCountLimit: 3,
        };
        const sequence = simulateDirectAttackSequence(common);
        const encounter = simulateExpectedWeaponEncounter({ ...common, maxAttacks: 100 });

        expect(sequence.attacksToKill).toBeNull();
        expect(sequence.attackCountLimitReached).toBe(true);
        expect(encounter.attacks).toBe(3);
        expect(encounter.timeToKillSeconds).toBeNull();
        expect(encounter.attackCountLimitReached).toBe(true);
        expect(encounter.evaluatedDurationSeconds).toBeCloseTo(2, 10);
    });

    it("uses the observed firing interval when the default attack safety budget is exhausted", () => {
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 1_000_000, shields: 0, overguard: 0,
            armor: 0, faction: "", attackIntervalSeconds: 0.001, infiniteAmmoActive: true,
        });
        expect(encounter.attacks).toBe(20_000);
        expect(encounter.timeToKillSeconds).toBeNull();
        expect(encounter.simulationAttackLimitReached).toBe(true);
        expect(encounter.evaluatedDurationSeconds).toBeCloseTo(20, 9);
        expect(encounter.damagePerSecond).toBeCloseTo(1_000, 7);
    });

    it("does not credit delayed damage beyond the default attack safety horizon", () => {
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 1_000_000, shields: 0, overguard: 0,
            armor: 0, faction: "", attackIntervalSeconds: 0.001, infiniteAmmoActive: true,
            attachedAttackDamageSequence: {
                rule: { ...toridCloudRule, firstTickDelaySeconds: 30, tickCount: 1 },
                profile: makeToridCloudProfile(),
            },
        });
        expect(encounter.attacks).toBe(20_000);
        expect(encounter.evaluatedDurationSeconds).toBeCloseTo(20, 9);
        expect(encounter.directDamageByPool.health).toBe(20_000);
        expect(encounter.totalDamage).toBe(20_000);
    });

    it("does not report an attack safety cap when the requested window ends first", () => {
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 1_000_000, shields: 0, overguard: 0,
            armor: 0, faction: "", attackIntervalSeconds: 0.001, infiniteAmmoActive: true,
            attackWindowSeconds: 20, stopAtSeconds: 20,
        });
        expect(encounter.attacks).toBe(20_000);
        expect(encounter.simulationAttackLimitReached).toBe(false);
        expect(encounter.evaluatedDurationSeconds).toBe(20);
    });

    it("allows a target to die on the final finite Incarnon attack", () => {
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 30,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            shotsPerMagazine: 24,
            attackCountLimit: 3,
            maxAttacks: 100,
        });

        expect(encounter.attacks).toBe(3);
        expect(encounter.timeToKillSeconds).toBeCloseTo(2, 10);
        expect(encounter.attackCountLimitReached).toBe(false);
    });

    it("applies Chamber bonuses to the first attack after each magazine reload", () => {
        const common = {
            damageByType: { impact: 100 },
            health: 550,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            shotsPerMagazine: 2,
            firstShotMagazineDamageBonus: 1,
            reloadDurationSeconds: 2,
        };

        const sequence = simulateDirectAttackSequence(common);
        const encounter = simulateExpectedWeaponEncounter({ ...common, maxAttacks: 6 });
        const ordinarySequence = simulateDirectAttackSequence({
            ...common,
            firstShotMagazineDamageBonus: 0,
        });

        // Hits land at 0, 1, 4, and 5 seconds. Chamber doubles the first and
        // third hits, which are the first ammo-consuming attacks per magazine.
        expect(sequence.attacksToKill).toBe(4);
        expect(sequence.timeToKillSeconds).toBeCloseTo(5, 10);
        expect(ordinarySequence.attacksToKill).toBe(6);
        expect(ordinarySequence.timeToKillSeconds).toBeCloseTo(9, 10);
        expect(encounter.attacks).toBe(4);
        expect(encounter.directDamageByPool.health).toBeCloseTo(550, 10);
        expect(encounter.timeToKillSeconds).toBeCloseTo(5, 10);
    });

    it("applies a final-shot magazine bonus to one hit among multishot projectiles", () => {
        const common = {
            damageByType: { impact: 100 },
            health: 2_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            expectedDamageMultiplier: 3,
            shotsPerMagazine: 4,
            lastShotMagazineDamageBonus: 2,
            reloadDurationSeconds: 2,
        };

        const encounter = simulateExpectedWeaponEncounter({ ...common, maxAttacks: 4 });
        const sequence = simulateDirectAttackSequence({ ...common, health: 1_400 });

        // The final 3-projectile attack adds a 200% bonus to one hit (200
        // damage), not to the complete volley (600 damage).
        expect(encounter.attacks).toBe(4);
        expect(encounter.directDamageByPool.health).toBeCloseTo(1_400, 10);
        expect(sequence.attacksToKill).toBe(4);
        expect(sequence.timeToKillSeconds).toBeCloseTo(3, 10);
        expect(sequence.damageByPool.health).toBeCloseTo(1_400, 10);
    });

    it("suppresses magazine reloads and Chamber bonuses while infinite ammo is active", () => {
        const common = {
            damageByType: { impact: 100 },
            health: 250,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            shotsPerMagazine: 1,
            firstShotMagazineDamageBonus: 1,
            reloadDurationSeconds: 10,
            infiniteAmmoActive: true,
        };

        const sequence = simulateDirectAttackSequence(common);
        const encounter = simulateExpectedWeaponEncounter({ ...common, maxAttacks: 5 });

        // Three unboosted hits land at 0, 1, and 2 seconds. The magazine size,
        // reload time, and first-shot bonus do not interrupt maintained Gale Force.
        expect(sequence.attacksToKill).toBe(3);
        expect(sequence.timeToKillSeconds).toBeCloseTo(2, 10);
        expect(encounter.attacks).toBe(3);
        expect(encounter.timeToKillSeconds).toBeCloseTo(2, 10);
        expect(encounter.directDamageByPool.health).toBeCloseTo(250, 10);
    });

    it("applies a first-shot Chamber multiplier to the DoT seeded by that attack", () => {
        const encounter = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            shotsPerMagazine: 16,
            firstShotMagazineDamageBonus: 0.4,
            dotDamagePerAttackByType: { slash: 20 },
            maxAttacks: 1,
            maxDurationSeconds: 7,
        });

        expect(encounter.statusDamageByPool.health).toBeCloseTo(28, 10);
    });

    it("keeps a partial final burst inside the magazine before reloading", () => {
        const result = simulateDirectAttackSequence({
            damageByType: { impact: 1 },
            health: 11,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1 / (3 / (0.5 + 2 * 0.1)),
            shotsPerMagazine: 10,
            reloadDurationSeconds: 2,
            burstCount: 3,
            burstDelaySeconds: 0.1,
            burstCycleRate: 2,
        });

        expect(result.attacksToKill).toBe(11);
        // The 10-round magazine ends in a one-shot burst after three full
        // bursts. Four trigger intervals and six intra-burst gaps precede reload.
        expect(result.timeToKillSeconds).toBeCloseTo(4 * 0.5 + 6 * 0.1 + 2, 10);
    });

    it("lets Toxin status ticks bypass Shields and kill after Overguard breaks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { toxin: 1 },
            health: 2,
            shields: 2,
            overguard: 1,
            armor: 0,
            faction: "",
            toxinBypassesShields: true,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            dotDamagePerAttackByType: { toxin: 6 },
        });

        expect(result.timeToKillSeconds).toBe(2);
        expect(result.directDamageByPool.overguard).toBe(1);
        expect(result.statusDamageByPool.overguard).toBe(0);
        expect(result.statusDamageByPool.shields).toBe(0);
        expect(result.statusDamageByPool.health).toBe(2);
        expect(result.remainingPools).toEqual({ overguard: 0, shields: 0, health: 0 });
    });

    it("applies Slash Bleed to Shields before Health and bypasses Armor", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1,
            shields: 2,
            overguard: 0,
            armor: 3_000,
            faction: "Grineer",
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            dotDamagePerAttackByType: { slash: 6 },
        });

        expect(result.timeToKillSeconds).toBe(3);
        expect(result.statusDamageByPool.shields).toBe(2);
        expect(result.statusDamageByPool.health).toBe(1);
    });

    it.each(["slash", "toxin"] as const)(
        "keeps independent %s proc timers beyond the Wiki's ten-number display limit",
        (type) => {
            const result = simulateExpectedWeaponEncounter({
                damageByType: {},
                health: 1_000,
                shields: 0,
                overguard: 0,
                armor: 0,
                faction: "",
                attackIntervalSeconds: 0.25,
                maxAttacks: 12,
                maxDurationSeconds: 20,
                expectedStatusApplicationsPerAttackByType: { [type]: 1 },
                dotDamagePerAttackByType: { [type]: 12 },
                dotDamagePerApplicationByType: { [type]: 12 },
            });

            expect(result.statusApplicationsByType[type]).toBe(12);
            // Each of 12 independent procs deals its full 12 damage over six ticks.
            expect(result.statusDamageByPool.health).toBeCloseTo(144, 10);
        },
    );

    it("schedules expected Blast damage at its delayed detonation time", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 6,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            blastDamagePerAttack: 6,
        });

        expect(result.attacks).toBe(1);
        expect(result.timeToKillSeconds).toBe(1.5);
        expect(result.statusDamageByPool.health).toBe(6);
        expect(result.remainingPools.health).toBe(0);
    });

    it("pays only normal single-target Blast stack damage on the afflicted target at cap", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 18,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.5,
            maxAttacks: 2,
            blastStackHitDamagePerProc: 3,
            expectedStatusApplicationsPerAttackByType: { blast: 1 },
            statusStackCaps: { blast: 2 },
        });

        expect(result.attacks).toBe(2);
        expect(result.timeToKillSeconds).toBeNull();
        expect(result.statusDamageByPool.health).toBe(2);
        expect(result.remainingPools.health).toBe(16);
    });

    it("pays each Blast stack's normal expiry damage together when the cap is reached", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 900,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.5,
            maxAttacks: 2,
            blastStackHitDamagePerProc: 100,
            expectedStatusApplicationsPerAttackByType: { blast: 1 },
            statusStackCaps: { blast: 2 },
        });

        expect(result.attacks).toBe(2);
        expect(result.timeToKillSeconds).toBeNull();
        expect(result.statusDamageByPool.health).toBeCloseTo(60, 5);
        expect(result.remainingPools.health).toBeCloseTo(840, 5);
    });

    it("applies Blast cap radial damage to configured nearby target pools", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 10000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.5,
            maxAttacks: 2,
            blastStackHitDamagePerProc: 100,
            expectedStatusApplicationsPerAttackByType: { blast: 1 },
            statusStackCaps: { blast: 2 },
            nearbyBlastEnemyCount: 2,
        });

        expect(result.blastCollateralEnemyCount).toBe(2);
        expect(result.blastCollateralDamageByPool.health).toBeCloseTo(1200, 5);
        expect(result.totalDamage).toBeCloseTo(60, 5);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("triggers a Blast radial on a killing blow that applies a new Blast proc", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { blast: 100 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            blastStackHitDamagePerProc: 10,
            expectedStatusApplicationsPerAttackByType: { blast: 1 },
            nearbyBlastEnemyCount: 1,
        });

        expect(result.timeToKillSeconds).toBe(0);
        expect(result.blastCollateralDamageByPool.health).toBeCloseTo(30, 5);
    });

    it("uses a four-stack Blast threshold for a boss target", () => {
        const boss = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.1,
            maxAttacks: 4,
            blastStackHitDamagePerProc: 100,
            expectedStatusApplicationsPerAttackByType: { blast: 1 },
            statusStackCaps: { blast: 4 },
        });

        expect(boss.attacks).toBe(4);
        expect(boss.timeToKillSeconds).toBeCloseTo(0.3, 10);
        expect(boss.statusDamageByPool.health).toBe(100);
        expect(boss.remainingPools.health).toBe(0);
    });

    it("applies Blast's one-damage minimum to a naturally expired stack", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            blastStackHitDamagePerProc: 2,
            expectedStatusApplicationsPerAttackByType: { blast: 1 },
        });

        expect(result.timeToKillSeconds).toBe(1.5);
        expect(result.statusDamageByPool.health).toBe(1);
    });

    it("scales the Blast fuse with status duration and preserves immediate detonation", () => {
        const extended = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 6,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            blastStackHitDamagePerProc: 20,
            expectedStatusApplicationsPerAttackByType: { blast: 1 },
            statusDurationMultiplier: 2,
        });
        const immediate = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 6,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            blastStackHitDamagePerProc: 20,
            expectedStatusApplicationsPerAttackByType: { blast: 1 },
            statusDurationMultiplier: 0,
        });

        expect(extended.timeToKillSeconds).toBe(3);
        expect(immediate.timeToKillSeconds).toBe(0);
    });

    it("ramps Health damage as expected Viral stacks accumulate between attacks", () => {
        const baseline = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 500,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 10,
        });
        const viral = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 500,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 10,
            expectedStatusApplicationsPerAttackByType: { viral: 1 },
        });

        expect(baseline.attacks).toBe(5);
        expect(baseline.timeToKillSeconds).toBe(4);
        expect(viral.attacks).toBe(4);
        expect(viral.timeToKillSeconds).toBe(3);
        expect(viral.directDamageByPool.health).toBe(500);
    });

    it.each([
        { attackIntervalSeconds: 5.999, expectedHealthDamage: 30 },
        { attackIntervalSeconds: 6 - 5e-10, expectedHealthDamage: 30 },
        { attackIntervalSeconds: 6, expectedHealthDamage: 20 },
        { attackIntervalSeconds: 6 + 5e-10, expectedHealthDamage: 20 },
    ])("expires Viral stacks at their six-second boundary before the next hit ($attackIntervalSeconds s)", ({
        attackIntervalSeconds,
        expectedHealthDamage,
    }) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds,
            maxAttacks: 2,
            maxDurationSeconds: 7,
            statusProcWeightsByType: { viral: 1 },
            statusRollsPerAttack: 1,
        });

        // The first guaranteed Viral stack doubles attack two just before its
        // six-second expiry. At the expiry time it is removed before the hit;
        // the second attack's new proc only affects later attacks.
        expect(result.directDamageByPool.health).toBeCloseTo(expectedHealthDamage, 12);
        expect(result.statusApplicationsByType.viral).toBe(2);
        expect(result.remainingPools.health).toBeCloseTo(100 - expectedHealthDamage, 12);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it.each([
        { projectiles: 1, interval: 0.5, attacks: 15 },
        { projectiles: 2, interval: 0.5, attacks: 9 },
    ])("replaces the oldest capped Viral timers for $projectiles projectile attacks", ({ projectiles, interval, attacks }) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 }, health: 100_000, shields: 0, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: interval, maxAttacks: attacks,
            expectedProjectiles: projectiles, statusProcWeightsByType: { viral: 1 },
            statusRollsPerAttack: projectiles,
        });
        const expiries: number[] = [];
        let expectedDamage = 0;
        for (let attack = 0; attack < attacks; attack++) {
            const time = attack * interval;
            for (let pellet = 0; pellet < projectiles; pellet++) {
                while (expiries.length && expiries[0] <= time) expiries.shift();
                const bonus = expiries.length ? 1 + 0.25 * (expiries.length - 1) : 0;
                expectedDamage += 10 * (1 + bonus);
                if (expiries.length === 10) expiries.shift();
                expiries.push(time + 6);
            }
        }
        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 8);
        expect(result.poolHistoryFallbackUsed).toBe(false);
    });

    it("refreshes capped Viral timers in the bounded expected-stack path", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 }, health: 1000, shields: 0, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: 4, maxAttacks: 4,
            statusStackCaps: { viral: 1 }, forcedStatusApplicationsPerAttackByType: { viral: 1 },
        });
        expect(result.directDamageByPool.health).toBeCloseTo(70, 8);
    });

    it("keeps probabilistic Viral replacements attached to their pool histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 }, health: 100_000, shields: 0, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: 4, maxAttacks: 4,
            statusProcWeightsByType: { viral: 1, impact: 1 }, statusRollsPerAttack: 10,
        });
        const binomial = (n: number, k: number) => {
            let coefficient = 1;
            for (let i = 1; i <= k; i++) coefficient *= (n - i + 1) / i;
            return coefficient / 2 ** n;
        };
        let expected = 0;
        for (let first = 0; first <= 10; first++) for (let second = 0; second <= 10; second++) {
            for (let third = 0; third <= 10; third++) {
                // At t=8 the first volley has expired. At t=12 the second
                // volley's surviving stacks were replaced oldest-first by the third.
                const activeAtEight = Math.min(10, second);
                const activeAtTwelve = Math.min(10, third);
                const multiplier = (stacks: number) => stacks > 0 ? 2 + 0.25 * (stacks - 1) : 1;
                const damage = 10 * (1 + multiplier(first) + multiplier(activeAtEight) + multiplier(activeAtTwelve));
                expected += damage * binomial(10, first) * binomial(10, second) * binomial(10, third);
            }
        }
        expect(result.directDamageByPool.health).toBeCloseTo(expected, 8);
        expect(result.poolHistoryFallbackUsed).toBe(false);
    });

    it.each(["corrosive", "magnetic", "puncture"] as const)(
        "refreshes the oldest capped %s stack across attacks", (type) => {
            const result = simulateExpectedWeaponEncounter({
                damageByType: { impact: 10 }, health: 1000, shields: type === "magnetic" ? 1000 : 0,
                overguard: 0, armor: type === "corrosive" ? 300 : 0, faction: "",
                attackIntervalSeconds: 4, maxAttacks: 4, statusStackCaps: { [type]: 1 },
                statusProcWeightsByType: { [type]: 1 }, statusRollsPerAttack: 1,
                critChance: 0, critMultiplier: 2,
            });
            const expected = type === "corrosive"
                ? 10 * (enemyArmorDamageMultiplier(300) + 3 * enemyArmorDamageMultiplier(222))
                : type === "magnetic" ? 70 : 41.5; // Puncture adds 5% critical chance on hits 2–4.
            if (type === "puncture") expect(result.directDamageByPool.health).toBeCloseTo(expected, 8);
            else expect(type === "magnetic" ? result.directDamageByPool.shields : result.directDamageByPool.health)
                .toBeCloseTo(expected, 8);
        },
    );

    it.each(["cold", "puncture"] as const)("excludes %s critical bonuses from area hits", (type) => {
        const input = {
            damageByType: { impact: 10 }, health: 1000, shields: 0, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: 1, maxAttacks: 3, critChance: 0.5, critMultiplier: 2,
            statusProcWeightsByType: { [type]: 1 }, statusRollsPerAttack: 1,
        };
        const direct = simulateExpectedWeaponEncounter(input);
        const area = simulateExpectedWeaponEncounter({ ...input, isAreaDamage: true });
        // Each area hit averages 1.5×. Direct hits also gain the status bonus.
        expect(area.directDamageByPool.health).toBeCloseTo(45, 8);
        expect(direct.directDamageByPool.health).toBeGreaterThan(area.directDamageByPool.health);
    });

    it("keeps Viral active through a Slash tick exactly at its expiry", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 6,
            statusStackCaps: { viral: 1 },
            forcedStatusApplicationsPerAttackByType: { viral: 1, slash: 1 },
            dotDamagePerAttackByType: { slash: 6 },
            dotDamagePerApplicationByType: { slash: 6 },
        });

        // Slash ticks at t=1 through t=6. Viral lasts six seconds; its stack
        // still amplifies the tick landing exactly at expiry, then expires.
        expect(result.attacks).toBe(1);
        expect(result.directDamageByPool.health).toBe(1);
        expect(result.statusDamageByPool.health).toBe(12);
        expect(result.statusApplicationsByType.viral).toBe(1);
        expect(result.statusApplicationsByType.slash).toBe(1);
        expect(result.timeToKillSeconds).toBeNull();
        expect(result.remainingPools.health).toBe(87);
    });

    it.each(["slashFirst", "toxinFirst"] as const)(
        "uses one Viral state for simultaneous Slash and Toxin ticks at expiry (%s)",
        (tickOrder) => {
            const dotRules = tickOrder === "slashFirst"
                ? { slash: 6, toxin: 6 }
                : { toxin: 6, slash: 6 };
            const result = simulateExpectedWeaponEncounter({
                damageByType: { impact: 1 },
                health: 1_000,
                shields: 0,
                overguard: 0,
                armor: 0,
                faction: "",
                attackIntervalSeconds: 1,
                maxAttacks: 1,
                maxDurationSeconds: 6,
                forcedStatusApplicationsPerAttackByType: { viral: 1, slash: 1, toxin: 1 },
                dotDamagePerAttackByType: dotRules,
                dotDamagePerApplicationByType: dotRules,
            });

            // Each status has six one-damage base ticks at t=1 through t=6.
            // Both ticks at t=6 must use the same active Viral state regardless
            // of which DoT type was inserted into the schedule first.
            expect(result.directDamageByPool.health).toBe(1);
            expect(result.statusDamageByPool.health).toBe(24);
            expect(result.statusApplicationsByType.viral).toBe(1);
            expect(result.statusApplicationsByType.slash).toBe(1);
            expect(result.statusApplicationsByType.toxin).toBe(1);
            expect(result.timeToKillSeconds).toBeNull();
            expect(result.remainingPools.health).toBe(975);
        },
    );

    it.each(["slashFirst", "electricityFirst"] as const)(
        "uses a stable type order for simultaneous DoT ticks crossing Overguard (%s)",
        (tickOrder) => {
            const dotRules = tickOrder === "slashFirst"
                ? { slash: 6, electricity: 6 }
                : { electricity: 6, slash: 6 };
            const result = simulateExpectedWeaponEncounter({
                damageByType: { impact: 1 },
                health: 2,
                shields: 0,
                overguard: 5,
                armor: 300,
                faction: "Grineer",
                attackIntervalSeconds: 1,
                maxAttacks: 1,
                maxDurationSeconds: 6,
                forcedStatusApplicationsPerAttackByType: { viral: 1, slash: 1, electricity: 1 },
                dotDamagePerAttackByType: dotRules,
                dotDamagePerApplicationByType: dotRules,
            });

            // Electricity ticks begin at t=0 while Slash begins at t=1, so
            // their later ticks coincide. The canonical type order is stable
            // even when the input records use the opposite insertion order.
            expect(result.attacks).toBe(1);
            expect(result.timeToKillSeconds).toBe(3);
            expect(result.statusDamageByPool.overguard).toBe(3.5);
            expect(result.remainingPools.health).toBe(0);
        },
    );

    it("averages the first Viral stack bonus across active-stack probability", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { viral: 1 },
            statusRollsPerAttack: 1,
        });

        // Each projectile reads Viral stacks applied by earlier projectiles
        // in its volley. The ordered two-attack expectation is 634.375 damage.
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.health).toBeCloseTo(634.375, 8);
    });

    it("applies Viral stacks between projectiles in one Health-only volley", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 4,
            expectedDamageMultiplier: 4,
            statusProcWeightsByType: { viral: 1 },
            statusRollsPerAttack: 4,
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        expect(result.attacks).toBe(1);
        expect(result.directDamageByPool.health).toBeCloseTo(775, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(4, 10);
    });

    it.each(["impact", "radiation", "void"] as const)(
        "keeps %s competing status weights in same-volley Viral probability",
        (neutralType) => {
            const result = simulateExpectedWeaponEncounter({
                damageByType: { impact: 100 },
                health: 10_000,
                shields: 0,
                overguard: 0,
                armor: 0,
                faction: "",
                expectedProjectiles: 2,
                expectedDamageMultiplier: 2,
                statusProcWeightsByType: { [neutralType]: 50, viral: 50 },
                statusRollsPerAttack: 2,
                attackIntervalSeconds: 1,
                attackCountLimit: 1,
                maxAttacks: 1,
                maxDurationSeconds: 1,
            });

            // Each projectile procs either the selected neutral status or Viral.
            // Viral from projectile one doubles only projectile two's Health damage.
            expect(result.directDamageByPool.health).toBeCloseTo(250, 10);
            expect(result.statusApplicationsByType.viral).toBeCloseTo(1, 10);
            expect(result.statusApplicationsByType[neutralType]).toBeCloseTo(1, 10);
        },
    );

    it("sequences fractional Multishot through its floor-ceiling projectile outcomes", () => {
        const projectileCountOutcomes = getDiscreteProjectileCountOutcomes(2.5);
        expect(projectileCountOutcomes).toEqual([
            { count: 2, probability: 0.5 },
            { count: 3, probability: 0.5 },
        ]);

        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2.5,
            expectedDamageMultiplier: 2.5,
            projectileCountOutcomes,
            statusProcWeightsByType: { impact: 50, viral: 50 },
            statusRollsPerAttack: 2.5,
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        // N=2 averages 250 damage; N=3 averages 431.25, then the two
        // outcomes are weighted equally by the 50% fractional pellet chance.
        expect(result.directDamageByPool.health).toBeCloseTo(340.625, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(1.25, 10);
        expect(result.statusApplicationsByType.impact).toBeCloseTo(1.25, 10);

        const scoreCount = (count: number) => simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: count,
            expectedDamageMultiplier: count,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(count),
            statusProcWeightsByType: { impact: 50, viral: 50 },
            statusRollsPerAttack: count,
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });
        expect(scoreCount(2).directDamageByPool.health).toBeCloseTo(250, 10);
        expect(scoreCount(3).directDamageByPool.health).toBeCloseTo(431.25, 10);

        const cappedResult = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 250,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2.5,
            expectedDamageMultiplier: 2.5,
            projectileCountOutcomes,
            statusProcWeightsByType: { impact: 50, viral: 50 },
            statusRollsPerAttack: 2.5,
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });
        expect(cappedResult.directDamageByPool.health).toBeCloseTo(237.5, 10);
        expect(cappedResult.remainingPools.health).toBeCloseTo(12.5, 10);

        const repeatedResult = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2.5,
            expectedDamageMultiplier: 2.5,
            projectileCountOutcomes,
            statusProcWeightsByType: { impact: 50, viral: 50 },
            statusRollsPerAttack: 2.5,
            attackIntervalSeconds: 1,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 2,
        });
        // Across two volleys the total projectile count is 4/5/6 with
        // probabilities 1/4, 1/2, and 1/4; Viral stacks carry across attacks.
        expect(repeatedResult.attacks).toBe(2);
        expect(repeatedResult.directDamageByPool.health).toBeCloseTo(858.3984375, 9);
    });

    it("keeps cross-attack Viral history when within-trigger sequencing is disabled", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(2),
            sequentialViralProjectileDamageEnabled: false,
            statusProcWeightsByType: { viral: 1 },
            statusRollsPerAttack: 2,
            attackIntervalSeconds: 1,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 2,
        });

        // The first volley is aggregated at 200 damage; its two guaranteed
        // Viral applications make the next volley deal 2.25x per projectile.
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.health).toBeCloseTo(650, 10);
    });

    it.each([
        {
            label: "150% Viral-only Status Chance",
            statusRollsPerAttack: 3,
            statusProcWeightsByType: { viral: 1 },
            expectedDamage: 312.5,
            expectedViralApplications: 3,
        },
        {
            label: "200% Status Chance split equally between Viral and Impact",
            statusRollsPerAttack: 4,
            statusProcWeightsByType: { impact: 50, viral: 50 },
            expectedDamage: 281.25,
            expectedViralApplications: 2,
        },
        {
            label: "250% Viral-only Status Chance",
            statusRollsPerAttack: 5,
            statusProcWeightsByType: { viral: 1 },
            expectedDamage: 337.5,
            expectedViralApplications: 5,
        },
    ])("sequences multiple same-projectile Viral rolls at $label", ({
        statusRollsPerAttack,
        statusProcWeightsByType,
        expectedDamage,
        expectedViralApplications,
    }) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType,
            statusRollsPerAttack,
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(expectedViralApplications, 10);
    });

    it("caps each ordered Viral projectile hit against remaining Health", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 250,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { viral: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        expect(result.attacks).toBe(1);
        expect(result.directDamageByPool.health).toBeCloseTo(225, 10);
        expect(result.remainingPools.health).toBeCloseTo(25, 10);
    });

    it("falls back to aggregate direct damage when a Viral volley exceeds the transition budget", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 10,
            expectedDamageMultiplier: 10,
            statusProcWeightsByType: { viral: 1 },
            statusRollsPerAttack: 5,
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        expect(result.attacks).toBe(1);
        expect(result.directDamageByPool.health).toBeCloseTo(1_000, 10);
        expect(result.remainingPools.health).toBeCloseTo(9_000, 10);
    });

    it("does not accumulate a status that the target is immune to", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 400,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 4,
            expectedStatusApplicationsPerAttackByType: { viral: 1 },
            statusImmuneTypes: ["viral"],
        });

        expect(result.attacks).toBe(4);
        expect(result.timeToKillSeconds).toBe(3);
    });

    it("keeps Radiation applications under Overguard while its effects are suppressed", () => {
        const whileOverguardRemains = simulateExpectedWeaponEncounter({
            damageByType: { impact: 0.25 },
            health: 100,
            shields: 0,
            overguard: 100,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            statusProcWeightsByType: { viral: 1, radiation: 1 },
            statusRollsPerAttack: 1,
        });
        const afterOverguardBreaks = simulateExpectedWeaponEncounter({
            damageByType: { impact: 0.25 },
            health: 100,
            shields: 0,
            overguard: 1,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 5,
            statusProcWeightsByType: { viral: 1, radiation: 1 },
            statusRollsPerAttack: 1,
        });

        expect(whileOverguardRemains.remainingPools.overguard).toBeGreaterThan(0);
        expect(whileOverguardRemains.statusApplicationsByType.radiation).toBeGreaterThan(0);
        expect(whileOverguardRemains.statusApplicationsByType.viral).toBeCloseTo(1.5, 12);
        expect(afterOverguardBreaks.statusApplicationsByType.radiation).toBeGreaterThan(0);
        expect(afterOverguardBreaks.statusApplicationsByType.radiation).toBeLessThan(5);
    });

    it.each([
        ["impact", 5],
        ["radiation", 10],
    ] as const)("replaces the oldest %s stack after its Wiki cap", (type, cap) => {
        const attacks = cap + 2;
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: attacks,
            maxDurationSeconds: attacks,
            expectedStatusApplicationsPerAttackByType: { [type]: 1 },
        });

        expect(result.statusApplicationsByType[type]).toBe(attacks);
    });

    it("treats 100% status chance as a guaranteed per-projectile proc", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            expectedProjectiles: 1,
            statusProcWeightsByType: { impact: 1 },
            statusRollsPerAttack: 1,
            directDamagePerStatusBonus: 0.8,
        });

        // The first attack guarantees Impact; its active type bonus applies to
        // the second attack. A Poisson approximation incorrectly assigns only
        // 1 - e^-1 probability to this guaranteed proc.
        expect(result.statusApplicationsByType.impact).toBe(2);
        expect(result.directDamageByPool.health).toBeCloseTo(280, 10);
    });

    it("models over-100% status rolls and fractional multishot independently", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { impact: 1, slash: 1 },
            // 150% chance on each projectile: one guaranteed roll plus a 50%
            // additional roll. The 0.5 multishot projectile is another
            // independent event. Galvanized also applies sequentially within
            // each trigger, so its later projectile uses statuses from earlier
            // projectiles in that same trigger.
            statusRollsPerAttack: 2.25,
            directDamagePerStatusBonus: 0.8,
        });

        const probabilityPerTypeAfterAttack = 1 - (0.375 * 0.6875);
        const probabilityPerTypePerProjectile = 0.625;
        const fractionalProjectileDamageWeight = (1 / 1.5) * 0.5;
        const firstAttackWithinVolleyBonus = fractionalProjectileDamageWeight * 100 * 0.8 *
            (2 * probabilityPerTypePerProjectile);
        const secondAttackWithinVolleyBonus = fractionalProjectileDamageWeight * 100 * 0.8 *
            (2 * (1 - probabilityPerTypeAfterAttack) * probabilityPerTypePerProjectile);
        const expectedDamage = 100 + firstAttackWithinVolleyBonus +
            100 * (1 + (2 * probabilityPerTypeAfterAttack * 0.8)) +
            secondAttackWithinVolleyBonus;
        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 10);
        expect(result.statusApplicationsByType.impact).toBeCloseTo(2.25, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(2.25, 10);
    });

    it("applies Tau vulnerability to later ordinary status rolls, but not Tau or forced procs", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            statusProcWeightsByType: { impact: 1, tau: 1 },
            statusRollsPerAttack: 1,
            forcedStatusApplicationsPerAttackByType: { impact: 1 },
        });

        // The first attack gives 0.5 Tau stacks. The next two attacks receive
        // +5% and +10% ordinary status chance, respectively. Forced Impact
        // applications and Tau's own proc chance are not amplified.
        expect(result.statusApplicationsByType.tau).toBeCloseTo(1.5, 10);
        expect(result.statusApplicationsByType.impact).toBeCloseTo(4.575, 10);
    });

    it("keeps Tau and Viral histories joint across fractional multishot and Health caps", () => {
        const input = {
            damageByType: { impact: 100 },
            health: 250,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            statusProcWeightsByType: { tau: 1, viral: 1 },
            statusRollsPerAttack: 1.5,
            attackIntervalSeconds: 1,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1,
        } as const;
        const result = simulateExpectedWeaponEncounter({
            ...input,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(1.5),
        });
        const expectedValueFallback = simulateExpectedWeaponEncounter(input);

        // The first trigger has one or two projectiles with equal probability.
        // A one-projectile hit leaves 150 Health; its equally likely Tau or
        // Viral history makes the capped second-trigger damage average 137.5.
        // A two-projectile hit leaves 50 Health, so the second trigger deals
        // 50 in either projectile-count branch. Total expected Health damage
        // is 150 + (137.5 + 50) / 2 = 243.75, with 6.25 Health remaining.
        expect(result.directDamageByPool.health).toBeCloseTo(243.75, 10);
        expect(result.remainingPools.health).toBeCloseTo(6.25, 10);
        expect(result.timeToKillSeconds).toBeNull();
        expect(expectedValueFallback.directDamageByPool.health).toBeCloseTo(250, 10);
    });

    it("keeps Tau-conditioned fractional status odds attached across later attacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(1.5),
            statusProcWeightsByType: { tau: 1, viral: 1 },
            statusRollsPerAttack: 1.5,
            attackIntervalSeconds: 1,
            attackCountLimit: 3,
            maxAttacks: 3,
            maxDurationSeconds: 2,
        });

        // Independent enumeration retains each one/two-projectile outcome and
        // its Tau stack count. A Tau stack raises later projectile status rolls;
        // Viral stacks then scale later direct damage, so averaging the status
        // tables across Tau histories changes the encounter score.
        expect(result.directDamageByPool.health).toBeCloseTo(70.7437353515625, 10);
        expect(result.statusApplicationsByType.tau).toBeCloseTo(2.25, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(2.45625, 10);
    });

    it("carries bounded Tau stack histories across attacks and respects the stack cap", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.01,
            maxAttacks: 3,
            attackCountLimit: 3,
            maxDurationSeconds: 1,
            statusProcWeightsByType: { slash: 1, tau: 1 },
            statusRollsPerAttack: 3,
            statusStackCaps: { tau: 3 },
        });

        const expectedCappedStacksAfter = (attacks: number) => {
            let expectedStacks = 0;
            let combinationCount = 1;
            for (let tauProcs = 0; tauProcs <= attacks; tauProcs++) {
                if (tauProcs > 0) {
                    combinationCount = combinationCount * (attacks - tauProcs + 1) / tauProcs;
                }
                expectedStacks += Math.min(tauProcs, 3) * combinationCount / 2 ** attacks;
            }
            return expectedStacks;
        };
        const expectedTauApplications = expectedCappedStacksAfter(9);
        const expectedSlashApplications = 3 * 1.5 + 0.15 * (
            expectedCappedStacksAfter(3) + expectedCappedStacksAfter(6)
        );

        // Each attack has three baseline rolls. With a three-stack cap,
        // after nine rolls the exact stack count is min(Binomial(9, 0.5), 3).
        // The later Slash rolls use the stack count retained by each history.
        expect(result.statusApplicationsByType.tau).toBeCloseTo(expectedTauApplications, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(expectedSlashApplications, 10);
        expect(result.statusApplicationsByType.tau).toBeLessThan(3);
        expect(result.statusApplicationsByType.slash).toBeLessThan(5.175);
    });

    it("expires Tau stacks per history before applying a later capped event", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 4,
            maxAttacks: 3,
            attackCountLimit: 3,
            maxDurationSeconds: 10,
            statusProcWeightsByType: { slash: 1, tau: 1 },
            statusRollsPerAttack: 3,
            statusStackCaps: { tau: 3 },
        });

        const threeRollOutcomes = [0, 1, 2, 3].map((tauProcs) => ({
            tauProcs,
            probability: [1, 3, 3, 1][tauProcs]! / 8,
        }));
        let expectedTauApplications = 0;
        let expectedSlashApplications = 4.5;
        for (const first of threeRollOutcomes) {
            for (const second of threeRollOutcomes) {
                for (const third of threeRollOutcomes) {
                    const probability = first.probability * second.probability * third.probability;
                    const secondAdded = Math.min(second.tauProcs, 3 - first.tauProcs);
                    // At t=8, the first event's stacks expire. The second
                    // event's stacks remain and constrain the third event.
                    const thirdAdded = Math.min(third.tauProcs, 3 - secondAdded);
                    expectedTauApplications +=
                        (first.tauProcs + secondAdded + thirdAdded) * probability;
                    expectedSlashApplications +=
                        0.15 * (first.tauProcs + secondAdded) * probability;
                }
            }
        }

        expect(result.statusApplicationsByType.tau).toBeCloseTo(expectedTauApplications, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(expectedSlashApplications, 10);
        expect(result.statusApplicationsByType.tau).toBeCloseTo(3.796875, 10);
        expect(result.statusApplicationsByType.tau).toBeLessThan(4.5);
    });

    it("caps Tau vulnerability at ten stacks while replacing expired timers", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 3,
            maxAttacks: 5,
            statusProcWeightsByType: { slash: 1, tau: 1 },
            statusRollsPerAttack: 20,
        });

        // Each volley replaces the oldest stacks. The +100% cap remains
        // active after the first volley, including at t=9 and t=12.
        expect(result.statusApplicationsByType.tau).toBe(50);
        expect(result.statusApplicationsByType.slash).toBe(90);
    });

    it("applies per-status direct-damage bonuses as encounter statuses accumulate", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            expectedStatusApplicationsPerAttackByType: { impact: 1 },
            directDamagePerStatusBonus: 0.8,
            totalDamageBonus: 0.5,
        });

        const oneActiveStatusProbability = 1 - Math.exp(-1);
        expect(result.directDamageByPool.health).toBeCloseTo(
            100 + 100 * ((1.5 + 0.8 * oneActiveStatusProbability) / 1.5),
            10,
        );
    });

    it("applies Cedo-style additive per-status damage to later direct hits", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            expectedStatusApplicationsPerAttackByType: { heat: 0.5, cold: 0.5 },
            intrinsicDamagePerStatusBonus: 0.6,
            intrinsicDamagePerStatusMode: "additiveBase",
        });

        const oneAttackPresence = 1 - Math.exp(-0.5);
        const twoAttackPresence = 1 - Math.exp(-1);
        const oneAttackTypeCount = 2 * oneAttackPresence;
        const twoAttackTypeCount = 2 * twoAttackPresence;
        // Fractional applications create a fractional expected active-type
        // count on each later hit rather than crossing a binary threshold.
        expect(result.directDamageByPool.health).toBeCloseTo(
            100 + 100 * (1 + 0.6 * oneAttackTypeCount) + 100 * (1 + 0.6 * twoAttackTypeCount),
            10,
        );
    });

    it("keeps Cedo glaive direct-hit passive multiplicative to base damage", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 200 },
            health: 2_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            expectedStatusApplicationsPerAttackByType: { heat: 0.5, cold: 0.5 },
            totalDamageBonus: 1,
            directDamagePerStatusBonus: 0.4,
            intrinsicDamagePerStatusBonus: 0.6,
            intrinsicDamagePerStatusMode: "multiplicativeBase",
        });

        const oneAttackTypeCount = 2 * (1 - Math.exp(-0.5));
        const twoAttackTypeCount = 2 * (1 - Math.exp(-1));
        const glaiveMultiplier = (typeCount: number) =>
            (2 * (1 + 0.6 * typeCount) + 0.4 * typeCount) / 2;
        expect(result.directDamageByPool.health).toBeCloseTo(
            200 + 200 * glaiveMultiplier(oneAttackTypeCount) + 200 * glaiveMultiplier(twoAttackTypeCount),
            10,
        );
    });

    it("applies a guaranteed forced status as fully present on the next hit", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            intrinsicDamagePerStatusBonus: 0.6,
        });

        expect(result.directDamageByPool.health).toBeCloseTo(100 + 160, 10);
    });

    it("keeps Tau out of Galvanized counts while including it in intrinsic Cedo-style counts", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            externalStatusTypes: ["tau"],
            directDamagePerStatusBonus: 0.4,
            intrinsicDamagePerStatusBonus: 0.6,
        });

        // The first hit receives Cedo's 60% per Tau status, but not Galvanized's 40%.
        expect(result.directDamageByPool.health).toBeCloseTo(320, 10);
    });

    it("preserves fractional per-type presence for forced status applications", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            forcedStatusApplicationsPerAttackByType: { heat: 0.25, cold: 0.25 },
            intrinsicDamagePerStatusBonus: 0.6,
        });

        expect(result.directDamageByPool.health).toBeCloseTo(100 + 130, 10);
    });

    it("does not apply direct-hit per-status bonuses to scheduled DoT damage", () => {
        const baseInput = {
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            expectedStatusApplicationsPerAttackByType: { heat: 1, slash: 1 },
            dotDamagePerAttackByType: { slash: 10 },
            dotDamagePerApplicationByType: { slash: 10 },
        } as const;
        const withoutBonus = simulateExpectedWeaponEncounter(baseInput);
        const withBonus = simulateExpectedWeaponEncounter({
            ...baseInput,
            directDamagePerStatusBonus: 1,
            intrinsicDamagePerStatusBonus: 0.6,
        });

        expect(withBonus.directDamageByPool.health).toBeGreaterThan(withoutBonus.directDamageByPool.health);
        expect(withBonus.statusDamageByPool.health).toBe(withoutBonus.statusDamageByPool.health);
        expect(withBonus.statusDamageByPool.health).toBeCloseTo(20, 10);
    });

    it("applies the target's four-stack Cold cap while Overguard remains", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 10_000,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            expectedStatusApplicationsPerAttackByType: { cold: 10 },
        });

        expect(result.attacks).toBe(2);
        const probabilityOfAnyColdStack = 1 - Math.exp(-10);
        const coldCriticalDamageBonus = 0.2 + 0.05 * probabilityOfAnyColdStack;
        expect(result.directDamageByPool.overguard).toBeCloseTo(
            150 + 100 * (1 + 0.5 * (1 + coldCriticalDamageBonus)),
            10,
        );
    });

    it("keeps Blast's ten-stack detonation threshold on an Overguarded target", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 0,
            shields: 0,
            overguard: 290,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.1,
            maxAttacks: 10,
            blastStackHitDamagePerProc: 100,
            expectedStatusApplicationsPerAttackByType: { blast: 1 },
            statusStackCaps: { cold: 4 },
        });

        expect(result.attacks).toBe(10);
        expect(result.timeToKillSeconds).toBeCloseTo(0.9, 10);
        expect(result.statusDamageByPool.overguard).toBeCloseTo(290, 10);
    });

    it("limits accumulated Puncture crit support to three stacks for an Overguarded VIP", () => {
        const common = {
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.2,
            critMultiplier: 2,
            attackIntervalSeconds: 0.1,
            maxAttacks: 5,
            expectedStatusApplicationsPerAttackByType: { puncture: 1 },
        };
        const ordinary = simulateExpectedWeaponEncounter(common);
        const overguardedVip = simulateExpectedWeaponEncounter({
            ...common,
            statusStackCaps: { puncture: 3 },
        });

        expect(ordinary.directDamageByPool.health).toBeCloseTo(650, 10);
        expect(overguardedVip.directDamageByPool.health).toBeCloseTo(645, 10);
        expect(overguardedVip.directDamageByPool.health).toBeLessThan(ordinary.directDamageByPool.health);
    });

    it("freezes at ten Cold stacks, blocks new Cold during freeze, then restores three stacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 1,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 9,
            expectedStatusApplicationsPerAttackByType: { cold: 2 },
        });

        // Probability-weighted first-stack bonuses apply before the ten-stack
        // freeze; the full +1.0x bonus applies during the freeze, then three
        // residual stacks remain afterward.
        expect(result.directDamageByPool.health).toBeCloseTo(21.692176743153503, 10);
        expect(result.statusApplicationsByType.cold).toBe(14);
    });

    it("ramps Heat armor strip through the documented stages over two seconds", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            attackIntervalSeconds: 0.5,
            maxAttacks: 5,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
        });
        const expectedDamage = [0, 0.15, 0.3, 0.4, 0.5]
            .reduce((sum, strip) => sum + 100 * (1 - 0.9 * Math.sqrt(1 - strip)), 0);

        expect(result.attacks).toBe(5);
        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 10);
    });

    it("changes Heat armor strip only at the scheduled ramp boundary", () => {
        const input = {
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0,
            armor: 2_700, faction: "", attackIntervalSeconds: 0.5, maxAttacks: 2,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
        };
        const unstripped = 100 * (1 - 0.9);
        const stripped = 100 * (1 - 0.9 * Math.sqrt(0.85));
        expect(simulateExpectedWeaponEncounter({ ...input, attackIntervalSeconds: 0.5 - 5e-10 })
            .directDamageByPool.health).toBeCloseTo(2 * unstripped, 10);
        expect(simulateExpectedWeaponEncounter(input).directDamageByPool.health)
            .toBeCloseTo(unstripped + stripped, 10);
        expect(simulateExpectedWeaponEncounter({ ...input, attackIntervalSeconds: 0.5 + 5e-10 })
            .directDamageByPool.health).toBeCloseTo(unstripped + stripped, 10);
    });

    it("weights Cold critical damage by the probability that a stack is active", () => {
        const expectedColdStacks = 1.5;
        const probabilityOfAnyColdStack = 1 - Math.exp(-expectedColdStacks);
        const expectedColdCriticalDamageBonus =
            0.05 * probabilityOfAnyColdStack + 0.05 * expectedColdStacks;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 1,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1,
            expectedStatusApplicationsPerAttackByType: { cold: expectedColdStacks },
        });

        expect(result.directDamageByPool.health).toBeCloseTo(
            200 + 100 * (2 + expectedColdCriticalDamageBonus),
            10,
        );
    });

    it("branches Cold and Puncture stacks together before later critical outcomes", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 10,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { cold: 1, puncture: 1 },
            statusRollsPerAttack: 2,
            attackIntervalSeconds: 0.1,
            maxAttacks: 2,
        });

        // Two independent status rolls produce Cold2 / Cold1+Puncture1 /
        // Puncture2 with probabilities 0.25 / 0.5 / 0.25. The second hit's
        // expected critical multiplier is therefore 5.99625.
        expect(result.directDamageByPool.health).toBeCloseTo(1_149.625, 10);
    });

    it("branches Cold and Puncture histories across fixed multi-projectile attacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 10,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(2),
            statusProcWeightsByType: { cold: 1, puncture: 1 },
            statusRollsPerAttack: 2,
            attackIntervalSeconds: 0.1,
            maxAttacks: 2,
        });

        // Four projectiles each see the preceding status rolls.
        expect(result.directDamageByPool.health).toBeCloseTo(enumerateCriticalStatusVolleyDamage(4), 10);
    });

    it("keeps fractional projectile presence attached to joint Cold/Puncture histories", () => {
        const projectileCount = 1.5;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 10,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            trackFractionalProjectilePresence: true,
            statusProcWeightsByType: { cold: 1, puncture: 1 },
            statusRollsPerAttack: projectileCount,
            attackIntervalSeconds: 0.1,
            maxAttacks: 2,
        });

        // The two attacks independently fire one or two projectiles.
        const expected = 0.25 * enumerateCriticalStatusVolleyDamage(2) +
            0.5 * enumerateCriticalStatusVolleyDamage(3) + 0.25 * enumerateCriticalStatusVolleyDamage(4);
        expect(result.directDamageByPool.health).toBeCloseTo(expected, 10);
    });

    function enumerateCriticalStatusVolleyDamage(projectiles: number): number {
        let expected = 0;
        for (let sequence = 0; sequence < 2 ** projectiles; sequence++) {
            let cold = 0, puncture = 0;
            for (let projectile = 0; projectile < projectiles; projectile++) {
                const coldBonus = cold >= 10 ? 1 : cold > 0 ? 0.1 + (cold - 1) * 0.05 : 0;
                expected += 100 * (1 + (0.5 + Math.min(5, puncture) * 0.05) * (9 + coldBonus)) / 2 ** projectiles;
                if (sequence & (1 << projectile)) cold++;
                else puncture++;
            }
        }
        return expected;
    }

    it("rolls one critical outcome for a merged continuous-beam tick", () => {
        const input = {
            damageByType: { impact: 100 }, health: 1000, shields: 300, overguard: 0,
            armor: 0, faction: "", critChance: 0.5, critMultiplier: 2,
            expectedProjectiles: 2, expectedDamageMultiplier: 2,
            attackIntervalSeconds: 1, maxAttacks: 1,
        };
        // One tick deals 200 or 400. The latter is capped at 300 Shields.
        expect(simulateExpectedWeaponEncounter({ ...input, mergedProjectileCriticalRoll: true })
            .directDamageByPool.shields).toBeCloseTo(250, 10);
        // Independent projectile crits yield 200 / 300 / 400 with weights 1/4, 1/2, 1/4.
        expect(simulateExpectedWeaponEncounter(input).directDamageByPool.shields).toBeCloseTo(275, 10);
    });

    it("keeps fractional beam multishot independent of its shared critical roll", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 }, health: 1000, shields: 250, overguard: 0,
            armor: 0, faction: "", critChance: 0.5, critMultiplier: 2,
            expectedProjectiles: 1.5, expectedDamageMultiplier: 1.5, mergedProjectileCriticalRoll: true,
            attackIntervalSeconds: 1, maxAttacks: 1,
        });
        expect(result.directDamageByPool.shields).toBeCloseTo(187.5, 10);
    });

    it("retains the rolled beam size in each damaging proc", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 10_000, shields: 0, overguard: 0, armor: 0, faction: "",
            critChance: 0, critMultiplier: 2, expectedProjectiles: 1.5, expectedDamageMultiplier: 1.5,
            mergedProjectileCriticalRoll: true, statusProcWeightsByType: { slash: 1 }, statusRollsPerAttack: 0.75,
            dotDamagePerAttackByType: { slash: 75 }, dotDamagePerApplicationByType: { slash: 100 },
            attackIntervalSeconds: 10, attackCountLimit: 1, maxAttacks: 1, maxDurationSeconds: 1.1,
        });
        // A 50% proc chance on one or two merged beams gives 0.5 × E[M²] × 10 per tick.
        expect(result.statusDamageByPool.health).toBeCloseTo(12.5, 8);
    });

    it("keeps the shared beam critical tier attached to its damaging procs", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 }, health: 35, shields: 0, overguard: 0, armor: 0, faction: "",
            critChance: 0.5, critMultiplier: 2, expectedProjectiles: 2, expectedDamageMultiplier: 2,
            mergedProjectileCriticalRoll: true, statusProcWeightsByType: { slash: 1 }, statusRollsPerAttack: 2,
            dotDamagePerAttackByType: { slash: 120 }, dotDamagePerApplicationByType: { slash: 60 },
            attackIntervalSeconds: 10, attackCountLimit: 1, maxAttacks: 1, maxDurationSeconds: 1.1,
        });
        // Critical ticks kill immediately. The surviving noncritical half receives
        // two 10 / 1.5 damage Slash ticks from the supplied average seed.
        expect(result.statusDamageByPool.health).toBeCloseTo(20 / 3, 8);
    });

    it("correlates fractional beam size, crits and Slash proc damage", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 0 }, health: 1.1, shields: 0, overguard: 0, armor: 0, faction: "",
            critChance: 0.5, critMultiplier: 2, expectedProjectiles: 1.5, expectedDamageMultiplier: 1.5,
            mergedProjectileCriticalRoll: true, statusProcWeightsByType: { slash: 1 }, statusRollsPerAttack: 0.75,
            dotDamagePerAttackByType: { slash: 6.75 }, dotDamagePerApplicationByType: { slash: 9 },
            attackIntervalSeconds: 10, attackCountLimit: 1, maxAttacks: 1, maxDurationSeconds: 1.1,
        });
        // One beam has 50% status chance and two have 100%. The shared
        // critical roll yields 0.6/1.2 or 1.2/2.4 damage before the cap.
        const expected = 0.25 * (0.6 + 1.1) / 2 + 0.5 * 1.1;
        expect(result.statusDamageByPool.health).toBeCloseTo(expected, 8);
    });

    it("uses the combined beam status chance for subsequent hits", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 50 }, health: 10_000, shields: 0, overguard: 0, armor: 0, faction: "",
            critChance: 0, critMultiplier: 2, expectedProjectiles: 2, expectedDamageMultiplier: 2,
            mergedProjectileCriticalRoll: true, statusProcWeightsByType: { viral: 1 }, statusRollsPerAttack: 0.8,
            attackIntervalSeconds: 0.1, attackCountLimit: 2, maxAttacks: 2, maxDurationSeconds: 0.2,
        });
        // The first merged tick has 80% Viral chance, so the second deals
        // 100 × (0.2 + 0.8 × 2) after the first 100 damage.
        expect(result.directDamageByPool.health).toBeCloseTo(280, 8);
    });

    it("mixes combined beam status rolls over fractional multishot", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 40 }, health: 10_000, shields: 0, overguard: 0, armor: 0, faction: "",
            critChance: 0, critMultiplier: 2, expectedProjectiles: 2.5, expectedDamageMultiplier: 2.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(2.5),
            mergedProjectileCriticalRoll: true, statusProcWeightsByType: { viral: 1 }, statusRollsPerAttack: 1,
            attackIntervalSeconds: 0.1, attackCountLimit: 2, maxAttacks: 2, maxDurationSeconds: 0.2,
        });
        // One tick rolls 80% or 120% status equally. It produces 0, 1, or 2
        // Viral stacks with probabilities 10%, 80%, and 10%. The second hit
        // therefore averages 100 × (0.1 + 0.8 × 2 + 0.1 × 2.25).
        expect(result.directDamageByPool.health).toBeCloseTo(292.5, 8);
    });

    it("keeps ordinary beam status merged when a forced proc also applies", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 40 }, health: 10_000, shields: 0, overguard: 0, armor: 0, faction: "",
            critChance: 0, critMultiplier: 2, expectedProjectiles: 2.5, expectedDamageMultiplier: 2.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(2.5),
            mergedProjectileCriticalRoll: true, statusProcWeightsByType: { viral: 1 }, statusRollsPerAttack: 1,
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            attackIntervalSeconds: 0.1, attackCountLimit: 2, maxAttacks: 2, maxDurationSeconds: 0.2,
        });
        // The forced Slash proc is applied after the merged tick. Ordinary
        // Viral still rolls at 80% or 120%, giving the same 10/80/10 stack
        // distribution as the unforced beam oracle.
        expect(result.directDamageByPool.health).toBeCloseTo(292.5, 8);
    });

    it("retains the shared beam critical tier for the combined Heat stream", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 0 }, health: 2.5, shields: 0, overguard: 0, armor: 0, faction: "",
            critChance: 0.5, critMultiplier: 2, expectedProjectiles: 2, expectedDamageMultiplier: 2,
            mergedProjectileCriticalRoll: true, statusProcWeightsByType: { heat: 1 }, statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { heat: 13.5 }, dotDamagePerApplicationByType: { heat: 13.5 },
            dotSeedDamagePerApplicationByType: { heat: 13.5 }, dotAccumulatorDamagePerApplicationByType: { heat: 0 },
            heatDotTickDamagePerProc: 2.25, heatDotAccumulatorDamagePerTick: 0,
            attackIntervalSeconds: 10, attackCountLimit: 1, maxAttacks: 1, maxDurationSeconds: 1.1,
        });
        // Combined 100% status guarantees one proc. Shared crits yield
        // 1.5 / 3 damage before the 2.5 Health cap.
        expect(result.statusDamageByPool.health).toBeCloseTo(2, 8);
    });

    it.each([ ["cold", 410], ["puncture", 305] ] as const)("applies %s critical bonuses between projectiles in one volley", (type, expected) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0,
            armor: 0, faction: "", critChance: type === "cold" ? 1 : 0.5, critMultiplier: 2,
            expectedProjectiles: 2, expectedDamageMultiplier: 2,
            statusProcWeightsByType: { [type]: 1 }, statusRollsPerAttack: 2,
            attackIntervalSeconds: 1, maxAttacks: 1,
        });
        expect(result.directDamageByPool.health).toBeCloseTo(expected, 10);
    });

    it.each([ ["cold", 613.75], ["puncture", 457.5] ] as const)("weights uncertain %s procs within a volley", (type, expected) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0,
            armor: 0, faction: "", critChance: type === "cold" ? 1 : 0.5, critMultiplier: 2,
            expectedProjectiles: 3, expectedDamageMultiplier: 3,
            statusProcWeightsByType: { [type]: 1 }, statusRollsPerAttack: 1.5,
            attackIntervalSeconds: 1, maxAttacks: 1,
        });
        expect(result.directDamageByPool.health).toBeCloseTo(expected, 10);
    });

    it.each([ ["cold", 845], ["puncture", 630] ] as const)("carries %s volley stacks into the next attack", (type, expected) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0,
            armor: 0, faction: "", critChance: type === "cold" ? 1 : 0.5, critMultiplier: 2,
            expectedProjectiles: 2, expectedDamageMultiplier: 2,
            statusProcWeightsByType: { [type]: 1 }, statusRollsPerAttack: 2,
            attackIntervalSeconds: 1, maxAttacks: 2,
        });
        expect(result.directDamageByPool.health).toBeCloseTo(expected, 10);
    });

    it("combines Cold and Puncture rolls across projectiles without treating them as independent procs", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0,
            armor: 0, faction: "", critChance: 0.5, critMultiplier: 2,
            expectedProjectiles: 3, expectedDamageMultiplier: 3,
            statusProcWeightsByType: { cold: 1, puncture: 1 }, statusRollsPerAttack: 3,
            attackIntervalSeconds: 1, maxAttacks: 1,
        });
        // Enumerate the eight mutually exclusive status sequences independently.
        let expected = 0;
        for (let sequence = 0; sequence < 8; sequence++) {
            let cold = 0, puncture = 0;
            for (let projectile = 0; projectile < 3; projectile++) {
                const coldBonus = cold ? 0.1 + (cold - 1) * 0.05 : 0;
                expected += 100 * (1 + (0.5 + puncture * 0.05) * (1 + coldBonus)) / 8;
                if (sequence & (1 << projectile)) cold++;
                else puncture++;
            }
        }
        expect(result.directDamageByPool.health).toBeCloseTo(expected, 10);
    });

    it("freezes on the tenth Cold proc before the next projectile", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0,
            armor: 0, faction: "", critChance: 1, critMultiplier: 2,
            expectedProjectiles: 11, expectedDamageMultiplier: 11,
            statusProcWeightsByType: { cold: 1 }, statusRollsPerAttack: 11,
            attackIntervalSeconds: 1, maxAttacks: 1,
        });
        expect(result.directDamageByPool.health).toBeCloseTo(2570, 10);
    });

    it("uses the full nine-stack Cold critical bonus before freezing", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0,
            armor: 0, faction: "", critChance: 1, critMultiplier: 2,
            attackIntervalSeconds: 1, maxAttacks: 2,
            forcedStatusApplicationsPerAttackByType: { cold: 9 },
        });
        expect(result.directDamageByPool.health).toBeCloseTo(450, 10);
    });

    it("tracks Cold freeze and residual-stack critical bonuses in bounded histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 1,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { cold: 1 },
            statusRollsPerAttack: 4,
            attackIntervalSeconds: 1,
            maxAttacks: 6,
        });

        // Hits see 0, 4, 8, then 10 Cold stacks before the freeze bonus.
        expect(result.attacks).toBe(6);
        expect(result.directDamageByPool.health).toBeCloseTo(1_490, 10);
    });

    it("keeps Cold freeze and residual bonuses until their scheduled boundaries", () => {
        const input = {
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0,
            armor: 0, faction: "", critChance: 1, critMultiplier: 2, maxAttacks: 2,
            forcedStatusApplicationsPerAttackByType: { cold: 10 },
        };
        const damageAt = (interval: number) => simulateExpectedWeaponEncounter({
            ...input, attackIntervalSeconds: interval,
        }).directDamageByPool.health;

        // The first hit freezes. The second sees ten stacks before 3s,
        // three residual stacks from 3s to 9s, and none from 9s onward.
        expect(damageAt(3 - 5e-10)).toBeCloseTo(500, 9);
        expect(damageAt(3)).toBeCloseTo(420, 9);
        expect(damageAt(9 - 5e-10)).toBeCloseTo(420, 9);
        expect(damageAt(9)).toBeCloseTo(400, 9);
    });

    it("keeps the exact Cold critical bonus at four stacks while Overguard remains", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 5_000,
            armor: 0,
            faction: "",
            critChance: 1,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { cold: 1 },
            statusRollsPerAttack: 4,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
        });

        expect(result.directDamageByPool.overguard).toBeCloseTo(425, 10);
    });

    it("expires exact Puncture critical stacks before a later attack", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { puncture: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 11,
            maxAttacks: 2,
        });

        expect(result.directDamageByPool.health).toBeCloseTo(300, 10);
    });

    it("keeps critical and defense histories joint across six status types", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 10,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: {
                cold: 1,
                puncture: 1,
                corrosive: 1,
                heat: 1,
                slash: 1,
                electricity: 1,
            },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 1, electricity: 1 },
            dotDamagePerApplicationByType: { slash: 1, electricity: 1 },
            attackIntervalSeconds: 0.1,
            maxAttacks: 2,
            maxDurationSeconds: 1.5,
        });

        // The first hit is 550. On the second hit, Cold or Puncture is selected
        // with probability 1/6 each; the other four types do not alter crits.
        expect(result.directDamageByPool.health).toBeCloseTo(1_108.3333333333333, 10);
    });

    it("keeps the ordinary Cold critical bonus capped at 50% before freeze", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1,
            expectedStatusApplicationsPerAttackByType: { cold: 9 },
        });

        // The mean-field presence probability is slightly below one.
        expect(result.directDamageByPool.health).toBeCloseTo(150 + 100 * 1.75, 3);
    });

    it("retains Heat presence and ramp timing across attacks for armor strip", () => {
        const perAttackPresence = 0.25;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 1,
            statusProcWeightsByType: { heat: 1 },
            statusRollsPerAttack: perAttackPresence,
            attackIntervalSeconds: 0.5,
            maxAttacks: 3,
            maxDurationSeconds: 1,
        });
        const damageAtStrip = (strip: number) => 100 * (1 - 0.9 * Math.sqrt(1 - strip));
        const expectedSecondHit = (1 - perAttackPresence) * damageAtStrip(0) +
            perAttackPresence * damageAtStrip(0.15);
        const expectedThirdHit = 0.5625 * damageAtStrip(0) +
            0.1875 * damageAtStrip(0.3) +
            0.1875 * damageAtStrip(0.15) +
            0.0625 * damageAtStrip(0.3);

        expect(result.directDamageByPool.health).toBeCloseTo(10 + expectedSecondHit + expectedThirdHit, 10);
    });

    it("keeps Heat proc presence, armor, and the minimum tick damage on the same history", () => {
        const input = {
            damageByType: { impact: 0 },
            health: 1_000_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { heat: 1 },
            statusRollsPerAttack: 0.5,
            dotDamagePerAttackByType: { heat: 100 },
            dotDamagePerApplicationByType: { heat: 100 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        };
        const result = simulateExpectedWeaponEncounter(input);
        const healthCap = 3.1;
        const exactDamagePerProc = (100 / 6) * enemyArmorDamageMultiplier(1_890);
        const capped = simulateExpectedWeaponEncounter({ ...input, health: healthCap });

        // One Heat proc occurs with probability 1/2. Its first t=1 tick sees
        // the proc's full 30% armor strip and exceeds the one-damage floor;
        // averaging the tick and strip first returned 1.044643464776708.
        expect(result.statusDamageByPool.health).toBeCloseTo(0.5 * exactDamagePerProc, 12);
        expect(capped.statusDamageByPool.health).toBeCloseTo(0.5 * Math.min(healthCap, exactDamagePerProc), 12);
        expect(capped.remainingPools.health).toBeCloseTo(healthCap - 0.5 * healthCap, 12);
        expect(result.statusApplicationsByType.heat).toBeCloseTo(0.5, 12);
    });

    it("keeps different Heat proc seeds attached to their capped histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 0 },
            health: 1.2,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { heat: 1 },
            statusRollsPerAttack: 0.5,
            dotDamagePerAttackByType: { heat: 6 },
            dotDamagePerApplicationByType: { heat: 6 },
            attackIntervalSeconds: 1,
            shotsPerMagazine: 2,
            firstShotMagazineDamageBonus: 0.5,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1.1,
        });

        // Independent attack rolls yield four equally likely Heat histories.
        // The first and second seeds are 1.5 and 1.0, so capped expected damage
        // is (1.2 + 1.0 + 1.2) / 4 = 0.85. Replacing both seeds by their 1.25
        // average before the Health cap returned 0.90.
        expect(result.statusDamageByPool.health).toBeCloseTo(0.85, 12);
        expect(result.remainingPools.health).toBeCloseTo(0.35, 12);
        expect(result.statusApplicationsByType.heat).toBeCloseTo(1, 12);
    });

    it("keeps Condition Overload Heat seeds attached to their prior-status histories", () => {
        const input = {
            damageByType: { impact: 0 },
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { heat: 1 },
            statusRollsPerAttack: 0.5,
            dotDamagePerAttackByType: { heat: 6 },
            dotDamagePerApplicationByType: { heat: 6 },
            conditionOverloadDamagePerStatusBonus: 0.5,
            attackIntervalSeconds: 1,
            shotsPerMagazine: 2,
            firstShotMagazineDamageBonus: 0.5,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1.1,
        };
        const exactOutcomes = [0, 1].flatMap((firstHeat) => [0, 1].map((secondHeat) => {
            const firstSeed = firstHeat * 1.5;
            const secondSeed = secondHeat * (firstHeat ? 1.5 : 1);
            return {
                probability: 0.25,
                damage: firstHeat + secondHeat > 0 ? Math.max(1, firstSeed + secondSeed) : 0,
            };
        }));
        const expectedUncappedDamage = exactOutcomes.reduce(
            (sum, outcome) => sum + outcome.probability * outcome.damage,
            0,
        );
        const expectedCappedDamage = exactOutcomes.reduce(
            (sum, outcome) => sum + outcome.probability * Math.min(2.2, outcome.damage),
            0,
        );
        const bracketedExactDamage = [0, 1].flatMap((firstHeat) => [0, 1].map((secondHeat) => {
            const firstSeed = firstHeat * 1.5;
            const secondSeed = secondHeat * (firstHeat ? 1.25 : 1);
            const damage = firstHeat + secondHeat > 0 ? Math.max(1, firstSeed + secondSeed) : 0;
            return Math.min(2.6, damage) * 0.25;
        })).reduce((sum, damage) => sum + damage, 0);
        const uncapped = simulateExpectedWeaponEncounter({ ...input, health: 1_000_000 });
        const capped = simulateExpectedWeaponEncounter({ ...input, health: 2.2 });
        const bracketed = simulateExpectedWeaponEncounter({
            ...input,
            health: 2.6,
            totalDamageBonus: 1,
        });

        // On the second attack, Heat from the first attack is active with
        // probability 1/2. Condition Overload therefore gives the second Heat
        // seed 1.5 on the first-Heat branch and 1.0 otherwise. The four exact
        // histories total 1.375 uncapped and 1.175 after the Health cap; using
        // the mean 1.25 CO multiplier in each branch returned 1.2375 capped.
        expect(expectedUncappedDamage).toBeCloseTo(1.375, 12);
        expect(expectedCappedDamage).toBeCloseTo(1.175, 12);
        expect(bracketedExactDamage).toBeCloseTo(1.275, 12);
        expect(uncapped.statusDamageByPool.health).toBeCloseTo(expectedUncappedDamage, 12);
        expect(capped.statusDamageByPool.health).toBeCloseTo(expectedCappedDamage, 12);
        expect(bracketed.statusDamageByPool.health).toBeCloseTo(bracketedExactDamage, 12);
    });

    it("uses the pre-volley Condition Overload history for multishot Heat seeds", () => {
        const input = {
            damageByType: { impact: 0 },
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { heat: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { heat: 6 },
            dotDamagePerApplicationByType: { heat: 6 },
            conditionOverloadDamagePerStatusBonus: 0.5,
            attackIntervalSeconds: 1,
            shotsPerMagazine: 2,
            firstShotMagazineDamageBonus: 0.5,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1.1,
        };
        const result = simulateExpectedWeaponEncounter({ ...input, health: 4 });
        const uncapped = simulateExpectedWeaponEncounter({ ...input, health: 1_000_000 });

        // Each pellet independently has a 50% Heat chance. Every second-volley
        // Heat seed uses the same pre-volley snapshot: +50% CO if either first-
        // volley pellet proc'd, otherwise no CO bonus. Capping each exact seed
        // history at 4 Health yields 2.625 expected damage; the uncapped result
        // is 2.875. Averaging CO before applying the cap yields 2.6875.
        expect(uncapped.statusDamageByPool.health).toBeCloseTo(2.875, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(2.625, 12);
        expect(result.remainingPools.health).toBeCloseTo(1.375, 12);
        expect(result.statusApplicationsByType.heat).toBeCloseTo(2, 12);
    });

    it("keeps multishot Heat critical seeds attached to their source projectiles", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 0 },
            health: 1.5,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { heat: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { heat: 9 },
            dotDamagePerApplicationByType: { heat: 9 },
            attackIntervalSeconds: 2,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // Per projectile, Heat yields a 1-damage tick with probability 1/4, a
        // 2-damage critical tick with probability 1/4, or no seed with
        // probability 1/2. Exact enumeration caps the combined two-projectile
        // tick at 1 Health on average. Replacing both seeds with their 1.5 mean
        // before the 1.5-Health cap yields 1.125 instead.
        expect(result.statusDamageByPool.health).toBeCloseTo(1, 12);
        expect(result.remainingPools.health).toBeCloseTo(0.5, 12);
        expect(result.statusApplicationsByType.heat).toBeCloseTo(1, 12);
    });

    it("applies a single Heat proc's own critical seed before capping the tick", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 0 },
            health: 1.5,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { heat: 1 },
            statusRollsPerAttack: 0.5,
            dotDamagePerAttackByType: { heat: 4.5 },
            dotDamagePerApplicationByType: { heat: 9 },
            attackIntervalSeconds: 2,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // The Heat proc lands with 50% probability. Conditional on landing,
        // its tick is 1 or 2 damage with equal probability; the Health cap
        // yields 0.625 expected damage instead of 0.75 from the mean seed.
        expect(result.statusDamageByPool.health).toBeCloseTo(0.625, 12);
        expect(result.remainingPools.health).toBeCloseTo(0.875, 12);
        expect(result.statusApplicationsByType.heat).toBeCloseTo(0.5, 12);
    });

    it("keeps multishot Heat critical seeds joint with later Condition Overload snapshots", () => {
        const pelletOutcomes = [
            { heat: false, criticalMultiplier: 1, probability: 0.25 },
            { heat: false, criticalMultiplier: 2, probability: 0.25 },
            { heat: true, criticalMultiplier: 1, probability: 0.25 },
            { heat: true, criticalMultiplier: 2, probability: 0.25 },
        ];
        let exactCappedDamage = 0;
        let exactUncappedDamage = 0;
        for (const firstPellet of pelletOutcomes) {
            for (const secondPellet of pelletOutcomes) {
                for (const thirdPellet of pelletOutcomes) {
                    for (const fourthPellet of pelletOutcomes) {
                        const firstVolleySeed = Number(firstPellet.heat) * firstPellet.criticalMultiplier +
                            Number(secondPellet.heat) * secondPellet.criticalMultiplier;
                        const secondVolleySeed = (
                            Number(thirdPellet.heat) * thirdPellet.criticalMultiplier +
                            Number(fourthPellet.heat) * fourthPellet.criticalMultiplier
                        ) * (firstVolleySeed > 0 ? 1.5 : 1);
                        const hasHeat = firstPellet.heat || secondPellet.heat ||
                            thirdPellet.heat || fourthPellet.heat;
                        const rawDamage = hasHeat ? Math.max(1, firstVolleySeed + secondVolleySeed) : 0;
                        const probability = firstPellet.probability * secondPellet.probability *
                            thirdPellet.probability * fourthPellet.probability;
                        exactCappedDamage += probability * Math.min(3.5, rawDamage);
                        exactUncappedDamage += probability * rawDamage;
                    }
                }
            }
        }
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 0 },
            health: 3.5,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { heat: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { heat: 9 },
            dotDamagePerApplicationByType: { heat: 9 },
            conditionOverloadDamagePerStatusBonus: 0.5,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1.1,
        });

        // Independent critical and proc rolls give 2.640625 capped damage.
        // Retaining Condition Overload but averaging each Heat crit seed gives
        // 2.71875 against the same target.
        expect(exactUncappedDamage).toBeCloseTo(3.5625, 12);
        expect(exactCappedDamage).toBeCloseTo(2.640625, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(exactCappedDamage, 12);
        expect(result.remainingPools.health).toBeCloseTo(3.5 - exactCappedDamage, 12);
        expect(result.statusApplicationsByType.heat).toBeCloseTo(2, 12);
    });

    it("keeps mutually exclusive Heat and Corrosive histories separate for armor mitigation", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1_000 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            expectedProjectiles: 1,
            statusProcWeightsByType: { corrosive: 1, heat: 1 },
            statusRollsPerAttack: 1,
        });
        const expectedFirstHit = 1_000 * enemyArmorDamageMultiplier(2_700);
        const expectedSecondHit = 1_000 * 0.5 * (
            enemyArmorDamageMultiplier(2_700 * (1 - 0.26)) +
            enemyArmorDamageMultiplier(2_700 * (1 - 0.3))
        );

        expect(result.directDamageByPool.health).toBeCloseTo(expectedFirstHit + expectedSecondHit, 10);
    });

    it("uses each retained Heat and Corrosive armor history for a correlated Toxin tick", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 0 },
            health: 1_000_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { heat: 1, corrosive: 1, toxin: 1 },
            statusRollsPerAttack: 2,
            dotDamagePerAttackByType: { toxin: 100 },
            dotDamagePerApplicationByType: { toxin: 100 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });
        const damagePerToxinProcAtFirstTick = 100 / 6;
        const exactDamage = damagePerToxinProcAtFirstTick * (
            (2 / 9) * enemyArmorDamageMultiplier(1_890) +
            (2 / 9) * enemyArmorDamageMultiplier(1_998) +
            (2 / 9) * enemyArmorDamageMultiplier(2_700)
        );

        // Each of two projectiles independently selects Heat, Corrosive, or
        // Toxin. Among the nine histories, one Heat+Toxin ordering pair has
        // 30% Heat strip, one Corrosive+Toxin pair has 26% Corrosive strip,
        // and the double-Toxin history contributes two procs at full armor.
        expect(result.statusDamageByPool.health).toBeCloseTo(exactDamage, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(2.121469266983316, 12);
        expect(result.statusApplicationsByType.heat).toBeCloseTo(2 / 3, 12);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(2 / 3, 12);
        expect(result.statusApplicationsByType.toxin).toBeCloseTo(2 / 3, 12);

        const healthCap = 3.1;
        const cappedResult = simulateExpectedWeaponEncounter({
            damageByType: { impact: 0 },
            health: healthCap,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { heat: 1, corrosive: 1, toxin: 1 },
            statusRollsPerAttack: 2,
            dotDamagePerAttackByType: { toxin: 100 },
            dotDamagePerApplicationByType: { toxin: 100 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });
        const exactCappedDamage = (
            2 * Math.min(healthCap, damagePerToxinProcAtFirstTick * enemyArmorDamageMultiplier(1_890)) +
            2 * Math.min(healthCap, damagePerToxinProcAtFirstTick * enemyArmorDamageMultiplier(1_998)) +
            Math.min(healthCap, 2 * damagePerToxinProcAtFirstTick * enemyArmorDamageMultiplier(2_700))
        ) / 9;

        expect(cappedResult.statusDamageByPool.health).toBeCloseTo(exactCappedDamage, 12);
        expect(cappedResult.remainingPools.health).toBeCloseTo(healthCap - exactCappedDamage, 12);
    });

    it("keeps Viral, Heat, and Corrosive histories joint when scoring later armored hits", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1_000 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1,
            expectedProjectiles: 1,
            statusProcWeightsByType: { viral: 1, corrosive: 1, heat: 1 },
            statusRollsPerAttack: 0.5,
        });
        const damageAtArmor = (armor: number) => 1_000 * enemyArmorDamageMultiplier(armor);
        const expectedFirstHit = damageAtArmor(2_700);
        const expectedSecondHit = 0.5 * damageAtArmor(2_700) +
            (1 / 6) * 2 * damageAtArmor(2_700) +
            (1 / 6) * damageAtArmor(2_700 * (1 - 0.26)) +
            (1 / 6) * damageAtArmor(2_700 * (1 - 0.3));

        // One half of the first attack has no proc. The other half is split
        // evenly among Viral, Corrosive, and Heat; each affects only hit two.
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.health).toBeCloseTo(expectedFirstHit + expectedSecondHit, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(1 / 3, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(1 / 3, 10);
        expect(result.statusApplicationsByType.heat).toBeCloseTo(1 / 3, 10);
    });

    it("keeps Condition Overload and direct per-status bonuses correlated with active status history", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            expectedProjectiles: 1,
            critChance: 0.5,
            critMultiplier: 2,
            statusProcWeightsByType: { cold: 1, radiation: 1 },
            statusRollsPerAttack: 0.5,
            conditionOverloadDamagePerStatusBonus: 0.8,
            directDamagePerStatusBonus: 0.4,
        });
        const firstHit = 100 * 1.5;
        const secondHit = 100 * (
            0.5 * 1.5 +
            0.25 * 2.2 * 1.55 +
            0.25 * 2.2 * 1.5
        );

        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.health).toBeCloseTo(firstHit + secondHit, 10);
    });

    it("counts retained Tau status in exact Condition Overload histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 0,
            shields: 0,
            overguard: 10_000,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { tau: 1 },
            statusRollsPerAttack: 1,
            conditionOverloadDamagePerStatusBonus: 0.5,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1.1,
        });

        // The first hit applies Tau; its one active type contributes +50% to
        // the second hit. The expected damage is 100 + 150.
        expect(result.directDamageByPool.overguard).toBeCloseTo(250, 12);
        expect(result.statusApplicationsByType.tau).toBeCloseTo(2, 12);
    });

    it("uses the pre-attack Condition Overload snapshot for a multishot volley", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 4,
            maxDurationSeconds: 4,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { cold: 1, radiation: 1 },
            statusRollsPerAttack: 2,
            conditionOverloadDamagePerStatusBonus: 0.8,
        });

        // The first volley deals 200 damage and adds one or two status types
        // with equal probability. On later volleys, both pellets use the
        // pre-attack count: 360 damage with one type or 520 with two. Enumerating
        // the status and pool branches gives an expected kill time of 2.125s.
        expect(result.timeToKillSeconds).toBeCloseTo(2.125, 10);
    });

    it("keeps fractional multishot status bonuses coupled to projectile-count branches", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 400,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            maxDurationSeconds: 3,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            projectileCountOutcomes: [
                { count: 1, probability: 0.5 },
                { count: 2, probability: 0.5 },
            ],
            statusProcWeightsByType: { radiation: 1 },
            statusRollsPerAttack: 1.5,
            conditionOverloadDamagePerStatusBonus: 0.8,
            directDamagePerStatusBonus: 0.8,
        });

        // The canonical one/two-projectile branch controls both the direct
        // damage and within-volley status bonus. Later attacks use the active
        // Radiation bonus; exact branch kill times average to 1.25s.
        expect(result.timeToKillSeconds).toBeCloseTo(1.25, 10);
    });

    it("branches neutral status procs with sequential multishot per-status damage", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 250,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { radiation: 1 },
            statusRollsPerAttack: 1,
            directDamagePerStatusBonus: 0.8,
        });

        // Each pellet has a 50% Radiation proc chance. A proc from the first
        // pellet raises the second pellet from 100 to 180 damage. If the first
        // pellet does not proc, both pellets deal 100 and leave 50 Health; the
        // remaining branches die at the next attack, for a 0.5s mean TTK.
        expect(result.timeToKillSeconds).toBeCloseTo(0.5, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(250, 10);
    });

    it("branches multiple status rolls per projectile by distinct status presence", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 350,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { impact: 1, radiation: 1 },
            statusRollsPerAttack: 3,
            directDamagePerStatusBonus: 0.8,
        });

        // Each projectile gets one guaranteed roll and a 50% second roll.
        // The first projectile has a 25% chance to apply both distinct types,
        // letting the second hit deal 260 and kill; other branches kill next volley.
        expect(result.timeToKillSeconds).toBeCloseTo(0.75, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(350, 10);
    });

    it("keeps same-volley status branches attached across Overguard, Shield, and gate transitions", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1_000 },
            rawDamageByType: { impact: 1_000 },
            baseDamageTotal: 1_000,
            health: 80,
            shields: 100,
            overguard: 100,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1,
            expectedProjectiles: 3,
            expectedDamageMultiplier: 3,
            statusProcWeightsByType: { radiation: 1 },
            statusRollsPerAttack: 1.5,
            directDamagePerStatusBonus: 0.8,
            enemyShieldGateHitMode: "body",
        });

        // The first projectile breaks Overguard, the second breaks Shields,
        // and that Shield break gates the third projectile's Health damage.
        // Either of the first two Radiation procs raises that third hit to
        // 1,800 raw damage, enough to kill through the 0.05 gate; otherwise
        // the next attack finishes the remaining Health. No same-hit spill occurs.
        expect(result.timeToKillSeconds).toBeCloseTo(0.25, 10);
        expect(result.directDamageByPool.overguard).toBeCloseTo(100, 10);
        expect(result.directDamageByPool.shields).toBeCloseTo(100, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(80, 10);
    });

    it("routes direct-only multishot projectiles through sequential defense-pool breaks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1_000 },
            health: 80,
            shields: 100,
            overguard: 100,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 2,
            expectedProjectiles: 3,
            expectedDamageMultiplier: 3,
            critChance: 0,
            critMultiplier: 2,
            enemyShieldGateHitMode: "body",
        });

        // Pellet one breaks Overguard, pellet two breaks Shields, and the
        // resulting 0.1s enemy Shield Gate reduces pellet three to 5% Health
        // damage. The second attack then finishes the remaining Health.
        expect(result.timeToKillSeconds).toBeCloseTo(1, 10);
        expect(result.directDamageByPool).toEqual({ overguard: 100, shields: 100, health: 80 });
    });

    it("keeps high-pellet direct-only volleys sequential within the transition budget", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 40 },
            health: 1_000,
            shields: 120,
            overguard: 120,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: 8,
            expectedDamageMultiplier: 8,
            critChance: 0.5,
            critMultiplier: 2,
            enemyShieldGateHitMode: "body",
        });

        // Eight binary critical outcomes remain below the 1,024-transition
        // bound. Each projectile hits the current pool; bullets after the
        // Shield break use the 5% gate. Exact enumeration gives 10.5 Health.
        expect(result.directDamageByPool.overguard).toBeCloseTo(120, 10);
        expect(result.directDamageByPool.shields).toBeCloseTo(120, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(10.5, 10);
        expect(result.remainingPools).toEqual({ overguard: 0, shields: 0, health: 989.5 });
    });

    it("branches critical outcomes per direct projectile before crossing defense pools", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 60 },
            health: 100,
            shields: 100,
            overguard: 50,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            critChance: 0.5,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        // The first projectile always consumes the 50 Overguard. The second
        // independently deals 60 or 120 to Shields, capped at 100.
        expect(result.directDamageByPool.overguard).toBeCloseTo(50, 10);
        expect(result.directDamageByPool.shields).toBeCloseTo(80, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(0, 10);
        expect(result.remainingPools.shields).toBeCloseTo(20, 10);
    });

    it("keeps fractional direct-projectile counts attached to defense-pool branches", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 100,
            shields: 50,
            overguard: 50,
            armor: 0,
            faction: "",
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(1.5),
            critChance: 0,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        // The one-projectile branch only breaks Overguard. In the two-projectile
        // branch the second hit breaks Shields and starts a gate, with no later
        // pellet to reach Health. Pool damage therefore remains branch-correlated.
        expect(result.directDamageByPool.overguard).toBeCloseTo(50, 10);
        expect(result.directDamageByPool.shields).toBeCloseTo(25, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(0, 10);
        expect(result.remainingPools.overguard).toBeCloseTo(0, 10);
        expect(result.remainingPools.shields).toBeCloseTo(25, 10);
    });

    it("applies earlier Corrosive procs to later pellets in the same volley", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { corrosive: 1 },
            statusRollsPerAttack: 2,
        });

        // The first hit uses 100 armor. Its Corrosive proc removes 26% before
        // the second hit. The second Corrosive proc does not affect its own hit.
        expect(result.directDamageByPool.health).toBeCloseTo(
            100 * enemyArmorDamageMultiplier(100) + 100 * enemyArmorDamageMultiplier(74),
            10,
        );
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(2, 10);
    });

    it("keeps eight-pellet deterministic Corrosive armor histories within the transition budget", () => {
        const projectileCount = 8;
        const armorBeforeEachPellet = [100, 74, 68, 62, 56, 50, 44, 38];
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1 },
            statusRollsPerAttack: projectileCount,
        });
        const independentlyEnumeratedDamage = armorBeforeEachPellet.reduce(
            (sum, armor) => sum + 100 * enemyArmorDamageMultiplier(armor),
            0,
        );

        // Each pellet guarantees one Corrosive proc after its own hit. The
        // resulting one-state sequence is well below the 1,024-transition cap.
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedDamage, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(projectileCount, 10);
    });

    it("keeps stochastic eight-pellet Corrosive histories within the transition budget", () => {
        const projectileCount = 8;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1 },
            statusRollsPerAttack: projectileCount / 2,
        });

        let independentlyEnumeratedDamage = 0;
        for (let procMask = 0; procMask < 2 ** projectileCount; procMask++) {
            let corrosiveStacks = 0;
            let damage = 0;
            for (let pellet = 0; pellet < projectileCount; pellet++) {
                const armorStrip = corrosiveStacks <= 0
                    ? 0
                    : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                damage += 100 * enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                if ((procMask & (1 << pellet)) !== 0) corrosiveStacks++;
            }
            independentlyEnumeratedDamage += damage / (2 ** projectileCount);
        }

        // Each pellet has an independent 50% Corrosive proc chance. Merging by
        // stack count keeps this exact 8-pellet history far below the bound.
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedDamage, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(projectileCount / 2, 10);
    });

    it("keeps nine-pellet Corrosive histories exact at the transition-budget boundary", () => {
        const projectileCount = 9;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1 },
            statusRollsPerAttack: projectileCount / 2,
        });

        let independentlyEnumeratedDamage = 0;
        for (let procMask = 0; procMask < 2 ** projectileCount; procMask++) {
            let corrosiveStacks = 0;
            let damage = 0;
            for (let pellet = 0; pellet < projectileCount; pellet++) {
                const armorStrip = corrosiveStacks <= 0
                    ? 0
                    : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                damage += 100 * enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                if ((procMask & (1 << pellet)) !== 0) corrosiveStacks++;
            }
            independentlyEnumeratedDamage += damage / (2 ** projectileCount);
        }

        // Pool health keeps proc orders distinct, so nine binary pellets
        // generate 1,022 cumulative transitions, just below the 1,024 cap.
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedDamage, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(projectileCount / 2, 10);
    });

    it("keeps six-pellet critical and Corrosive histories exact within the extended budget", () => {
        const projectileCount = 6;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1 },
            statusRollsPerAttack: projectileCount / 2,
        });

        let independentlyEnumeratedDamage = 0;
        const outcomeCount = 2 ** projectileCount;
        for (let criticalMask = 0; criticalMask < outcomeCount; criticalMask++) {
            for (let procMask = 0; procMask < outcomeCount; procMask++) {
                let corrosiveStacks = 0;
                let damage = 0;
                for (let pellet = 0; pellet < projectileCount; pellet++) {
                    const armorStrip = corrosiveStacks <= 0
                        ? 0
                        : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                    const criticalMultiplier = (criticalMask & (1 << pellet)) !== 0 ? 2 : 1;
                    damage += 100 * criticalMultiplier * enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    if ((procMask & (1 << pellet)) !== 0) corrosiveStacks++;
                }
                independentlyEnumeratedDamage += damage / (outcomeCount ** 2);
            }
        }

        // Each pellet can independently crit and proc. The full tree contains
        // 5,460 cumulative hit/status transitions, below the scoped 8,192 cap.
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedDamage, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(projectileCount / 2, 10);
    });

    it("keeps bounded critical Corrosive histories exact when a neutral status competes for procs", () => {
        const projectileCount = 4;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, impact: 1 },
            statusRollsPerAttack: projectileCount / 2,
        });

        let independentlyEnumeratedDamage = 0;
        const criticalOutcomeCount = 2 ** projectileCount;
        const statusOutcomeCount = 3 ** projectileCount;
        for (let criticalMask = 0; criticalMask < criticalOutcomeCount; criticalMask++) {
            for (let statusCode = 0; statusCode < statusOutcomeCount; statusCode++) {
                let remainingStatusCode = statusCode;
                let corrosiveStacks = 0;
                let damage = 0;
                for (let pellet = 0; pellet < projectileCount; pellet++) {
                    const statusOutcome = remainingStatusCode % 3;
                    remainingStatusCode = Math.floor(remainingStatusCode / 3);
                    const armorStrip = corrosiveStacks <= 0
                        ? 0
                        : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                    const criticalMultiplier = (criticalMask & (1 << pellet)) !== 0 ? 2 : 1;
                    damage += 100 * criticalMultiplier * enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    if (statusOutcome === 1) corrosiveStacks++;
                }
                const statusHistoryProbability = statusCode
                    .toString(3)
                    .padStart(projectileCount, "0")
                    .split("")
                    .reduce((probability, digit) => probability * (digit === "0" ? 0.5 : 0.25), 1);
                independentlyEnumeratedDamage += damage * statusHistoryProbability / criticalOutcomeCount;
            }
        }

        // Two critical outcomes × three proc outcomes across four pellets
        // require 1,554 cumulative transitions, above the general 1,024 cap.
        expect(independentlyEnumeratedDamage).toBeCloseTo(500.8902714700804, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedDamage, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(1, 10);
    });

    it("keeps bounded same-volley per-status bonuses exact with Corrosive armor histories", () => {
        const projectileCount = 4;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, impact: 1 },
            statusRollsPerAttack: projectileCount / 2,
            directDamagePerStatusBonus: 0.8,
        });

        let independentlyEnumeratedDamage = 0;
        const criticalOutcomeCount = 2 ** projectileCount;
        const statusOutcomeCount = 3 ** projectileCount;
        for (let criticalMask = 0; criticalMask < criticalOutcomeCount; criticalMask++) {
            for (let statusCode = 0; statusCode < statusOutcomeCount; statusCode++) {
                let remainingStatusCode = statusCode;
                let corrosiveStacks = 0;
                let statusMask = 0;
                let damage = 0;
                for (let pellet = 0; pellet < projectileCount; pellet++) {
                    const statusOutcome = remainingStatusCode % 3;
                    remainingStatusCode = Math.floor(remainingStatusCode / 3);
                    const armorStrip = corrosiveStacks <= 0
                        ? 0
                        : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                    const distinctStatusCount = Number((statusMask & 1) !== 0) +
                        Number((statusMask & 2) !== 0);
                    const statusDamageMultiplier = 1 + 0.8 * distinctStatusCount;
                    const criticalMultiplier = (criticalMask & (1 << pellet)) !== 0 ? 2 : 1;
                    damage += 100 * criticalMultiplier * statusDamageMultiplier *
                        enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    if (statusOutcome === 1) {
                        corrosiveStacks++;
                        statusMask |= 1;
                    } else if (statusOutcome === 2) {
                        statusMask |= 2;
                    }
                }
                const statusHistoryProbability = statusCode
                    .toString(3)
                    .padStart(projectileCount, "0")
                    .split("")
                    .reduce((probability, digit) => probability * (digit === "0" ? 0.5 : 0.25), 1);
                independentlyEnumeratedDamage += damage * statusHistoryProbability / criticalOutcomeCount;
            }
        }

        expect(independentlyEnumeratedDamage).toBeCloseTo(757.0947408346259, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedDamage, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(1, 10);
    });

    it("keeps bounded Viral and Corrosive stacks exact within a critical volley", () => {
        const projectileCount = 4;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, viral: 1 },
            statusRollsPerAttack: projectileCount / 2,
        });

        let independentlyEnumeratedDamage = 0;
        const criticalOutcomeCount = 2 ** projectileCount;
        const statusOutcomeCount = 3 ** projectileCount;
        for (let criticalMask = 0; criticalMask < criticalOutcomeCount; criticalMask++) {
            for (let statusCode = 0; statusCode < statusOutcomeCount; statusCode++) {
                let remainingStatusCode = statusCode;
                let corrosiveStacks = 0;
                let viralStacks = 0;
                let damage = 0;
                for (let pellet = 0; pellet < projectileCount; pellet++) {
                    const statusOutcome = remainingStatusCode % 3;
                    remainingStatusCode = Math.floor(remainingStatusCode / 3);
                    const armorStrip = corrosiveStacks <= 0
                        ? 0
                        : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                    const viralDamageMultiplier = viralStacks <= 0
                        ? 1
                        : 2 + 0.25 * (viralStacks - 1);
                    const criticalMultiplier = (criticalMask & (1 << pellet)) !== 0 ? 2 : 1;
                    damage += 100 * criticalMultiplier * viralDamageMultiplier *
                        enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    if (statusOutcome === 1) corrosiveStacks++;
                    else if (statusOutcome === 2) viralStacks++;
                }
                const statusHistoryProbability = statusCode
                    .toString(3)
                    .padStart(projectileCount, "0")
                    .split("")
                    .reduce((probability, digit) => probability * (digit === "0" ? 0.5 : 0.25), 1);
                independentlyEnumeratedDamage += damage * statusHistoryProbability / criticalOutcomeCount;
            }
        }

        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedDamage, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(666.679996413686, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(1, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(1, 10);
    });

    it("keeps bounded multi-roll Viral and Corrosive histories exact within a critical volley", () => {
        const projectileCount = 4;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, viral: 1 },
            statusRollsPerAttack: projectileCount * 2,
        });

        const perProjectileStatusOutcomes = [
            { corrosive: 2, viral: 0, probability: 0.25 },
            { corrosive: 1, viral: 1, probability: 0.5 },
            { corrosive: 0, viral: 2, probability: 0.25 },
        ];
        let independentlyEnumeratedDamage = 0;
        for (let criticalMask = 0; criticalMask < 2 ** projectileCount; criticalMask++) {
            for (let statusCode = 0; statusCode < 3 ** projectileCount; statusCode++) {
                let remainingStatusCode = statusCode;
                let corrosiveStacks = 0;
                let viralStacks = 0;
                let damage = 0;
                let probability = 1 / (2 ** projectileCount);
                for (let projectile = 0; projectile < projectileCount; projectile++) {
                    const statusOutcome = perProjectileStatusOutcomes[remainingStatusCode % 3]!;
                    remainingStatusCode = Math.floor(remainingStatusCode / 3);
                    probability *= statusOutcome.probability;
                    const armorStrip = corrosiveStacks <= 0
                        ? 0
                        : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                    const viralDamageMultiplier = viralStacks <= 0
                        ? 1
                        : 2 + 0.25 * (Math.min(10, viralStacks) - 1);
                    const criticalMultiplier = (criticalMask & (1 << projectile)) !== 0 ? 2 : 1;
                    damage += 100 * criticalMultiplier * viralDamageMultiplier *
                        enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    corrosiveStacks = Math.min(10, corrosiveStacks + statusOutcome.corrosive);
                    viralStacks = Math.min(10, viralStacks + statusOutcome.viral);
                }
                independentlyEnumeratedDamage += damage * probability;
            }
        }

        // Each pellet has 2 crit outcomes × 3 status-count outcomes. The
        // complete tree is 6 + 36 + 216 + 1,296 = 1,554 transitions.
        expect(independentlyEnumeratedDamage).toBeCloseTo(957.9684312965013, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedDamage, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(4, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(4, 10);
    });

    it("retains multi-roll Viral and Corrosive histories across a Shield break", () => {
        const projectileCount = 4;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 50,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            enemyShieldGateHitMode: "weakspot",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, viral: 1 },
            statusRollsPerAttack: projectileCount * 2,
        });

        const perProjectileStatusOutcomes = [
            { corrosive: 2, viral: 0, probability: 0.25 },
            { corrosive: 1, viral: 1, probability: 0.5 },
            { corrosive: 0, viral: 2, probability: 0.25 },
        ];
        let independentlyEnumeratedHealthDamage = 0;
        let independentlyEnumeratedShieldDamage = 0;
        for (let criticalMask = 0; criticalMask < 2 ** projectileCount; criticalMask++) {
            for (let statusCode = 0; statusCode < 3 ** projectileCount; statusCode++) {
                let remainingStatusCode = statusCode;
                let corrosiveStacks = 0;
                let viralStacks = 0;
                let shields = 50;
                let healthDamage = 0;
                let shieldDamage = 0;
                let probability = 1 / (2 ** projectileCount);
                for (let projectile = 0; projectile < projectileCount; projectile++) {
                    const statusOutcome = perProjectileStatusOutcomes[remainingStatusCode % 3]!;
                    remainingStatusCode = Math.floor(remainingStatusCode / 3);
                    probability *= statusOutcome.probability;
                    const rawDamage = 100 * ((criticalMask & (1 << projectile)) !== 0 ? 2 : 1);
                    if (shields > 0) {
                        const appliedShieldDamage = Math.min(shields, rawDamage);
                        shields -= appliedShieldDamage;
                        shieldDamage += appliedShieldDamage;
                    } else {
                        const armorStrip = corrosiveStacks <= 0
                            ? 0
                            : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                        const viralDamageMultiplier = viralStacks <= 0
                            ? 1
                            : 2 + 0.25 * (Math.min(10, viralStacks) - 1);
                        healthDamage += rawDamage * viralDamageMultiplier *
                            enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    }
                    corrosiveStacks = Math.min(10, corrosiveStacks + statusOutcome.corrosive);
                    viralStacks = Math.min(10, viralStacks + statusOutcome.viral);
                }
                independentlyEnumeratedHealthDamage += healthDamage * probability;
                independentlyEnumeratedShieldDamage += shieldDamage * probability;
            }
        }

        expect(independentlyEnumeratedHealthDamage).toBeCloseTo(833.9491934100354, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedHealthDamage, 10);
        expect(result.directDamageByPool.shields).toBeCloseTo(independentlyEnumeratedShieldDamage, 10);
        expect(result.directDamageByPool.shields).toBeCloseTo(50, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(4, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(4, 10);
    });

    it("keeps an extended multi-roll Viral and Corrosive history exact through a Shield break", () => {
        const projectileCount = 4;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 50,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            enemyShieldGateHitMode: "weakspot",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, viral: 1 },
            statusRollsPerAttack: projectileCount * 3,
        });

        const perProjectileStatusOutcomes = [
            { corrosive: 3, viral: 0, probability: 1 / 8 },
            { corrosive: 2, viral: 1, probability: 3 / 8 },
            { corrosive: 1, viral: 2, probability: 3 / 8 },
            { corrosive: 0, viral: 3, probability: 1 / 8 },
        ];
        let independentlyEnumeratedHealthDamage = 0;
        for (let criticalMask = 0; criticalMask < 2 ** projectileCount; criticalMask++) {
            for (let statusCode = 0; statusCode < perProjectileStatusOutcomes.length ** projectileCount; statusCode++) {
                let remainingStatusCode = statusCode;
                let corrosiveStacks = 0;
                let viralStacks = 0;
                let shields = 50;
                let healthDamage = 0;
                let probability = 1 / (2 ** projectileCount);
                for (let projectile = 0; projectile < projectileCount; projectile++) {
                    const statusOutcome = perProjectileStatusOutcomes[
                        remainingStatusCode % perProjectileStatusOutcomes.length
                    ]!;
                    remainingStatusCode = Math.floor(
                        remainingStatusCode / perProjectileStatusOutcomes.length,
                    );
                    probability *= statusOutcome.probability;
                    const rawDamage = 100 * ((criticalMask & (1 << projectile)) !== 0 ? 2 : 1);
                    if (shields > 0) {
                        shields -= Math.min(shields, rawDamage);
                    } else {
                        const armorStrip = corrosiveStacks <= 0
                            ? 0
                            : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                        const viralDamageMultiplier = viralStacks <= 0
                            ? 1
                            : 2 + 0.25 * (Math.min(10, viralStacks) - 1);
                        healthDamage += rawDamage * viralDamageMultiplier *
                            enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    }
                    corrosiveStacks = Math.min(10, corrosiveStacks + statusOutcome.corrosive);
                    viralStacks = Math.min(10, viralStacks + statusOutcome.viral);
                }
                independentlyEnumeratedHealthDamage += healthDamage * probability;
            }
        }

        // The conservative bound is 8 + 64 + 512 + 4,096 = 4,680
        // transitions, within the scoped 8,192-transition ceiling.
        expect(independentlyEnumeratedHealthDamage).toBeCloseTo(957.2076847725326, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedHealthDamage, 10);
        expect(result.directDamageByPool.shields).toBeCloseTo(50, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(6, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(6, 10);
    });

    it("keeps extended multi-roll Viral and Corrosive histories exact across Overguard and Shields", () => {
        const projectileCount = 4;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 50,
            overguard: 50,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            enemyShieldGateHitMode: "weakspot",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, viral: 1 },
            statusRollsPerAttack: projectileCount * 3,
        });

        const perProjectileStatusOutcomes = [
            { corrosive: 3, viral: 0, probability: 1 / 8 },
            { corrosive: 2, viral: 1, probability: 3 / 8 },
            { corrosive: 1, viral: 2, probability: 3 / 8 },
            { corrosive: 0, viral: 3, probability: 1 / 8 },
        ];
        let independentlyEnumeratedHealthDamage = 0;
        for (let criticalMask = 0; criticalMask < 2 ** projectileCount; criticalMask++) {
            for (let statusCode = 0; statusCode < perProjectileStatusOutcomes.length ** projectileCount; statusCode++) {
                let remainingStatusCode = statusCode;
                let overguard = 50;
                let shields = 50;
                let corrosiveStacks = 0;
                let viralStacks = 0;
                let healthDamage = 0;
                let probability = 1 / (2 ** projectileCount);
                for (let projectile = 0; projectile < projectileCount; projectile++) {
                    const statusOutcome = perProjectileStatusOutcomes[
                        remainingStatusCode % perProjectileStatusOutcomes.length
                    ]!;
                    remainingStatusCode = Math.floor(
                        remainingStatusCode / perProjectileStatusOutcomes.length,
                    );
                    probability *= statusOutcome.probability;
                    const rawDamage = 100 * ((criticalMask & (1 << projectile)) !== 0 ? 2 : 1);
                    if (overguard > 0) {
                        overguard -= Math.min(overguard, rawDamage);
                    } else if (shields > 0) {
                        shields -= Math.min(shields, rawDamage);
                    } else {
                        const armorStrip = corrosiveStacks <= 0
                            ? 0
                            : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                        const viralDamageMultiplier = viralStacks <= 0
                            ? 1
                            : 2 + 0.25 * (Math.min(10, viralStacks) - 1);
                        healthDamage += rawDamage * viralDamageMultiplier *
                            enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    }
                    corrosiveStacks = Math.min(10, corrosiveStacks + statusOutcome.corrosive);
                    viralStacks = Math.min(10, viralStacks + statusOutcome.viral);
                }
                independentlyEnumeratedHealthDamage += healthDamage * probability;
            }
        }

        // The conservative bound is 8 + 64 + 512 + 4,096 = 4,680
        // transitions, within the scoped 8,192-transition ceiling.
        expect(independentlyEnumeratedHealthDamage).toBeCloseTo(698.1219337542572, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedHealthDamage, 10);
        expect(result.directDamageByPool.overguard).toBeCloseTo(50, 10);
        expect(result.directDamageByPool.shields).toBeCloseTo(50, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(6, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(6, 10);
    });

    it("keeps the extended status tree exact across multiple starting Shield states", () => {
        const projectileCount = 4;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 1_200,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            enemyShieldGateHitMode: "weakspot",
            attackIntervalSeconds: 9,
            maxAttacks: 2,
            maxDurationSeconds: 10,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, impact: 1 },
            statusStackCaps: { corrosive: 1, impact: 1 },
            statusRollsPerAttack: projectileCount * 0.5,
        });

        let independentlyEnumeratedHealthDamage = 0;
        let independentlyEnumeratedSecondAttackShieldDamage = 0;
        const perProjectileStatusOutcomes = [
            { corrosive: false, probability: 0.5 },
            { corrosive: true, probability: 0.25 },
            { corrosive: false, probability: 0.25 },
        ];
        for (let firstCriticalMask = 0; firstCriticalMask < 2 ** projectileCount; firstCriticalMask++) {
            let shieldsAfterFirstAttack = 1_200;
            for (let projectile = 0; projectile < projectileCount; projectile++) {
                shieldsAfterFirstAttack -= 100 * ((firstCriticalMask & (1 << projectile)) !== 0 ? 2 : 1);
            }
            for (let secondCriticalMask = 0; secondCriticalMask < 2 ** projectileCount; secondCriticalMask++) {
                for (let statusCode = 0; statusCode < perProjectileStatusOutcomes.length ** projectileCount; statusCode++) {
                    let remainingStatusCode = statusCode;
                    let shields = shieldsAfterFirstAttack;
                    let corrosiveStacks = 0;
                    let healthDamage = 0;
                    let shieldDamage = 0;
                    let probability = 1 / (2 ** (projectileCount * 2));
                    for (let projectile = 0; projectile < projectileCount; projectile++) {
                        const statusOutcome = perProjectileStatusOutcomes[
                            remainingStatusCode % perProjectileStatusOutcomes.length
                        ]!;
                        remainingStatusCode = Math.floor(
                            remainingStatusCode / perProjectileStatusOutcomes.length,
                        );
                        probability *= statusOutcome.probability;
                        const rawDamage = 100 * ((secondCriticalMask & (1 << projectile)) !== 0 ? 2 : 1);
                        if (shields > 0) {
                            const appliedShieldDamage = Math.min(shields, rawDamage);
                            shields -= appliedShieldDamage;
                            shieldDamage += appliedShieldDamage;
                        } else {
                            const armorStrip = corrosiveStacks <= 0
                                ? 0
                                : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                            healthDamage += rawDamage * enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                        }
                        corrosiveStacks = Math.min(1, corrosiveStacks + Number(statusOutcome.corrosive));
                    }
                    independentlyEnumeratedHealthDamage += healthDamage * probability;
                    independentlyEnumeratedSecondAttackShieldDamage += shieldDamage * probability;
                }
            }
        }

        // The first attack cannot break 1,200 Shields and deals 600 expected
        // damage. Corrosive (8s) and Impact (6s) expire before attack two at
        // t=9, merging prior status histories into five exact Shield states.
        // Its tree is bounded by 5 × 1,554 = 7,770 transitions.
        expect(independentlyEnumeratedHealthDamage).toBeCloseTo(30.536360679677223, 10);
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedHealthDamage, 10);
        expect(result.directDamageByPool.shields).toBeCloseTo(
            600 + independentlyEnumeratedSecondAttackShieldDamage,
            10,
        );
        expect(result.directDamageByPool.shields).toBeCloseTo(1_145.3125, 10);
    });

    it("keeps active status histories joint across multiple starting pool states", () => {
        const projectileCount = 3;
        const perProjectileStatusOutcomes = [
            { corrosive: false, impact: false, probability: 0.5 },
            { corrosive: true, impact: false, probability: 0.25 },
            { corrosive: false, impact: true, probability: 0.25 },
        ];
        let independentlyEnumeratedHealthDamage = 0;
        let independentlyEnumeratedShieldDamage = 0;
        const startingStatesAtSecondAttack = new Set<string>();
        for (let criticalMask = 0; criticalMask < 2 ** (projectileCount * 2); criticalMask++) {
            for (let statusCode = 0; statusCode < perProjectileStatusOutcomes.length ** (projectileCount * 2); statusCode++) {
                let remainingStatusCode = statusCode;
                let shields = 400;
                let corrosiveStacks = 0;
                let impactStacks = 0;
                let healthDamage = 0;
                let shieldDamage = 0;
                let probability = 1 / (2 ** (projectileCount * 2));
                for (let projectileIndex = 0; projectileIndex < projectileCount * 2; projectileIndex++) {
                    const statusOutcome = perProjectileStatusOutcomes[
                        remainingStatusCode % perProjectileStatusOutcomes.length
                    ]!;
                    remainingStatusCode = Math.floor(
                        remainingStatusCode / perProjectileStatusOutcomes.length,
                    );
                    probability *= statusOutcome.probability;
                    const rawDamage = 100 * ((criticalMask & (1 << projectileIndex)) !== 0 ? 2 : 1);
                    if (shields > 0) {
                        const appliedShieldDamage = Math.min(shields, rawDamage);
                        shields -= appliedShieldDamage;
                        shieldDamage += appliedShieldDamage;
                    } else {
                        const armorStrip = corrosiveStacks > 0 ? 0.26 : 0;
                        healthDamage += rawDamage * enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    }
                    if (statusOutcome.corrosive) corrosiveStacks = 1;
                    if (statusOutcome.impact) impactStacks = 1;
                    if (projectileIndex === projectileCount - 1) {
                        startingStatesAtSecondAttack.add([
                            shields.toPrecision(12),
                            healthDamage.toPrecision(12),
                            corrosiveStacks,
                            impactStacks,
                        ].join("|"));
                    }
                }
                independentlyEnumeratedHealthDamage += healthDamage * probability;
                independentlyEnumeratedShieldDamage += shieldDamage * probability;
            }
        }

        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 400,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            enemyShieldGateHitMode: "weakspot",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 2,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, impact: 1 },
            statusStackCaps: { corrosive: 1, impact: 1 },
            statusRollsPerAttack: projectileCount * 0.5,
        });

        // The first volley leaves 20 distinct Shield/Health and active-status
        // histories. The second three-projectile tree has 258 transitions per
        // starting state, so its 5,160-branch upper bound uses the extended
        // budget while keeping the Corrosive and Impact histories active.
        expect(independentlyEnumeratedHealthDamage).toBeCloseTo(395.04605728, 9);
        expect(independentlyEnumeratedShieldDamage).toBeCloseTo(400, 10);
        expect(result.attacks).toBe(2);
        expect(startingStatesAtSecondAttack.size).toBe(20);
        expect([...startingStatesAtSecondAttack].some((state) => state.endsWith("|1|1"))).toBe(true);
        expect(startingStatesAtSecondAttack.size * (6 + 36 + 216)).toBe(5_160);
        expect(startingStatesAtSecondAttack.size * (6 + 36 + 216)).toBeGreaterThan(1_024);
        expect(startingStatesAtSecondAttack.size * (6 + 36 + 216)).toBeLessThanOrEqual(8_192);
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedHealthDamage, 9);
        expect(result.directDamageByPool.shields).toBeCloseTo(independentlyEnumeratedShieldDamage, 10);
    });

    it("weights finite TTK from exact status and pool kill histories", () => {
        const projectileCount = 3;
        const perProjectileStatusOutcomes = [
            { corrosive: false, probability: 0.5 },
            { corrosive: true, probability: 0.25 },
            { corrosive: false, probability: 0.25 },
        ];
        let independentlyEnumeratedFirstAttackKillProbability = 0;
        for (let criticalMask = 0; criticalMask < 2 ** projectileCount; criticalMask++) {
            for (let statusCode = 0; statusCode < perProjectileStatusOutcomes.length ** projectileCount; statusCode++) {
                let remainingStatusCode = statusCode;
                let shields = 400;
                let health = 100;
                let corrosiveStacks = 0;
                let probability = 1 / (2 ** projectileCount);
                let killed = false;
                for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
                    const statusOutcome = perProjectileStatusOutcomes[
                        remainingStatusCode % perProjectileStatusOutcomes.length
                    ]!;
                    remainingStatusCode = Math.floor(
                        remainingStatusCode / perProjectileStatusOutcomes.length,
                    );
                    probability *= statusOutcome.probability;
                    if (killed) continue;

                    const rawDamage = 100 * ((criticalMask & (1 << projectileIndex)) !== 0 ? 2 : 1);
                    if (shields > 0) {
                        shields = Math.max(0, shields - rawDamage);
                    } else {
                        const armorStrip = corrosiveStacks > 0 ? 0.26 : 0;
                        health -= rawDamage * enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                        killed = health <= 0;
                    }
                    if (!killed && statusOutcome.corrosive) corrosiveStacks = 1;
                }
                if (killed) independentlyEnumeratedFirstAttackKillProbability += probability;
            }
        }

        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 100,
            shields: 400,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            enemyShieldGateHitMode: "weakspot",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 2,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, impact: 1 },
            statusStackCaps: { corrosive: 1, impact: 1 },
            statusRollsPerAttack: projectileCount * 0.5,
        });

        const independentlyEnumeratedExpectedTtk = 1 - independentlyEnumeratedFirstAttackKillProbability;
        expect(independentlyEnumeratedFirstAttackKillProbability).toBeCloseTo(0.125, 10);
        expect(independentlyEnumeratedExpectedTtk).toBeCloseTo(0.875, 10);
        expect(result.timeToKillSeconds).toBeCloseTo(independentlyEnumeratedExpectedTtk, 9);
    });

    it("weights Slash tick kill times across exact critical-hit pool histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 1,
            shields: 2,
            overguard: 0,
            armor: 3_000,
            faction: "Grineer",
            critChance: 0.5,
            critMultiplier: 10,
            attackIntervalSeconds: 10,
            maxAttacks: 1,
            maxDurationSeconds: 4,
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            dotDamagePerAttackByType: { slash: 6 },
            dotDamagePerApplicationByType: { slash: 6 },
        });

        // Impact deals 1.5 against Shields before the critical multiplier. The
        // normal hit leaves 0.5 Shield, so Bleed kills at t=2; the critical hit
        // removes both Shields without same-hit spill and kills at t=1.
        expect(result.directDamageByPool.shields).toBeCloseTo(1.75, 10);
        expect(result.statusDamageByPool.shields).toBeCloseTo(0.25, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(1, 10);
        expect(result.timeToKillSeconds).toBeCloseTo(1.5, 10);
    });

    it("keeps probabilistic Slash procs joint with critical and finite kill histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 9 },
            health: 10,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 2,
            maxAttacks: 2,
            maxDurationSeconds: 4,
            statusProcWeightsByType: { slash: 1 },
            statusRollsPerAttack: 0.5,
            dotDamagePerAttackByType: { slash: 6 },
            dotDamagePerApplicationByType: { slash: 6 },
        });

        // Half the first hits are critical and kill at t=0. A noncritical hit
        // leaves 1 Health. The supplied Slash seed is normalized to the 1.5
        // average critical multiplier, so its first tick is 2/3 damage; the
        // second direct hit at t=2 kills both proc and no-proc histories.
        // Expected TTK = 0.5×0 + 0.5×2 = 1s. The first Slash tick lands only
        // in one quarter of histories, for 1/6 expected damage.
        expect(result.directDamageByPool.health).toBeCloseTo(59 / 6, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(1 / 6, 10);
        expect(result.timeToKillSeconds).toBeCloseTo(1, 10);
        expect(result.remainingPools.health).toBe(0);
    });

    it("routes Slash ticks through the current pool after a same-time direct Shield break", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 2,
            shields: 2,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 3,
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            dotDamagePerAttackByType: { slash: 6 },
            dotDamagePerApplicationByType: { slash: 6 },
        });

        // The first Impact hit leaves 0.5 Shield. At t=1 the next direct hit
        // breaks that pool before the first Slash tick is resolved, so the
        // tick damages Health. Both direct hits happen before any same-time
        // status tick; the target is killed by the t=2 Slash tick.
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.shields).toBe(2);
        expect(result.directDamageByPool.health).toBe(0);
        expect(result.statusDamageByPool.shields).toBe(0);
        expect(result.statusDamageByPool.health).toBe(2);
        expect(result.timeToKillSeconds).toBe(2);
        expect(result.remainingPools).toEqual({ overguard: 0, shields: 0, health: 0 });
    });

    it("applies same-time Shield break routing before a Viral-amplified Slash tick", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 2,
            shields: 2,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 3,
            statusStackCaps: { viral: 1 },
            forcedStatusApplicationsPerAttackByType: { viral: 1, slash: 1 },
            dotDamagePerAttackByType: { slash: 6 },
            dotDamagePerApplicationByType: { slash: 6 },
        });

        // Attack one leaves 0.5 Shield and applies Viral plus Slash. At t=1,
        // attack two removes the remaining Shield before the queued Slash tick.
        // Viral is still active, so that tick routes to Health and deals two
        // damage, killing the target. The single-stack cap prevents refresh
        // from increasing Viral's multiplier before the tick.
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.shields).toBe(2);
        expect(result.directDamageByPool.health).toBe(0);
        expect(result.statusDamageByPool.shields).toBe(0);
        expect(result.statusDamageByPool.health).toBe(2);
        expect(result.timeToKillSeconds).toBe(1);
        expect(result.remainingPools).toEqual({ overguard: 0, shields: 0, health: 0 });
    });

    it("applies an active Viral stack to a later Slash tick", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 3,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            maxDurationSeconds: 2,
            forcedStatusApplicationsPerAttackByType: { viral: 1, slash: 1 },
            dotDamagePerAttackByType: { slash: 6 },
            dotDamagePerApplicationByType: { slash: 6 },
        });

        // Direct Impact leaves 2 Health. The same event applies Viral and
        // Slash; one active Viral stack doubles the first one-point Slash tick,
        // which kills at t=1. Viral does not retroactively amplify the direct hit.
        expect(result.directDamageByPool.health).toBe(1);
        expect(result.statusDamageByPool.health).toBe(2);
        expect(result.statusApplicationsByType.viral).toBe(1);
        expect(result.statusApplicationsByType.slash).toBe(1);
        expect(result.timeToKillSeconds).toBe(1);
        expect(result.remainingPools.health).toBe(0);
    });

    it("keeps guaranteed Slash seeds per projectile with random Viral", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 2 },
            health: 8,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            statusProcWeightsByType: { viral: 1, impact: 1 },
            statusRollsPerAttack: 2,
            forcedStatusApplicationsPerAttackByType: { slash: 2 },
            guaranteedForcedStatusApplicationsPerAttackByType: { slash: 2 },
            dotDamagePerAttackByType: { slash: 18 },
            dotDamagePerApplicationByType: { slash: 9 },
            dotSeedDamagePerApplicationByType: { slash: 9 },
            dotAccumulatorDamagePerApplicationByType: { slash: 0 },
        });
        // Enumerate independent critical and Viral counts, capping each tick
        // against the Health remaining after its own direct-hit outcomes.
        let expectedTick = 0;
        const probabilities = [0.25, 0.5, 0.25];
        for (let crits = 0; crits <= 2; crits++) {
            for (let viral = 0; viral <= 2; viral++) {
                const viralMultiplier = [1, 2, 2.25][viral]!;
                expectedTick += probabilities[crits]! * probabilities[viral]! *
                    Math.min(4 - 2 * crits, (2 + crits) * viralMultiplier);
            }
        }
        expect(result.directDamageByPool.health).toBeCloseTo(6, 9);
        expect(result.statusDamageByPool.health).toBeCloseTo(expectedTick, 9);
    });

    it("keeps decimal fractional guaranteed counts integral in each projectile history", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 2 },
            health: 5,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 1.1,
            expectedDamageMultiplier: 1.1,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(1.1),
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            statusProcWeightsByType: { impact: 1 },
            statusRollsPerAttack: 0,
            forcedStatusApplicationsPerAttackByType: { slash: 1.1 },
            guaranteedForcedStatusApplicationsPerAttackByType: { slash: 1.1 },
            dotDamagePerAttackByType: { slash: 9.9 },
            dotDamagePerApplicationByType: { slash: 9 },
            dotSeedDamagePerApplicationByType: { slash: 9 },
            dotAccumulatorDamagePerApplicationByType: { slash: 0 },
        });
        // One projectile leaves 3 Health and deals a 1.5 tick. Two leave
        // 1 Health, which caps their combined tick.
        expect(result.statusDamageByPool.health).toBeCloseTo(0.9 * 1.5 + 0.1 * 1, 9);
    });

    it("keeps fractional guaranteed Slash and random Viral on the same projectile histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 2 },
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(1.5),
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            statusProcWeightsByType: { viral: 1, impact: 1 },
            statusRollsPerAttack: 1.5,
            forcedStatusApplicationsPerAttackByType: { slash: 1.5 },
            guaranteedForcedStatusApplicationsPerAttackByType: { slash: 1.5 },
            dotDamagePerAttackByType: { slash: 13.5 },
            dotDamagePerApplicationByType: { slash: 9 },
            dotSeedDamagePerApplicationByType: { slash: 9 },
            dotAccumulatorDamagePerApplicationByType: { slash: 0 },
        });
        // Each present projectile seeds one Slash. Its independent Viral roll
        // contributes zero or one stack. Average over one and two projectiles.
        const one = 1.5 * (0.5 * 1 + 0.5 * 2);
        const two = 3 * (0.25 * 1 + 0.5 * 2 + 0.25 * 2.25);
        expect(result.statusDamageByPool.health).toBeCloseTo((one + two) / 2, 9);
    });

    it("retains guaranteed Slash seeds with a fractional extra projectile", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 2 },
            health: 5,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(1.5),
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            statusProcWeightsByType: { impact: 1 },
            statusRollsPerAttack: 0,
            forcedStatusApplicationsPerAttackByType: { slash: 1.5 },
            guaranteedForcedStatusApplicationsPerAttackByType: { slash: 1.5 },
            dotDamagePerAttackByType: { slash: 13.5 },
            dotDamagePerApplicationByType: { slash: 9 },
            dotSeedDamagePerApplicationByType: { slash: 9 },
            dotAccumulatorDamagePerApplicationByType: { slash: 0 },
        });
        // One projectile contributes 1 tick damage after its Health cap.
        // Two projectiles contribute 1/4 after direct-hit kills.
        expect(result.directDamageByPool.health).toBeCloseTo(3.875, 9);
        expect(result.statusDamageByPool.health).toBeCloseTo(0.625, 9);
    });

    it("retains separate guaranteed Slash critical seeds with zero status chance", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 2 },
            health: 10,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            statusProcWeightsByType: { impact: 1 },
            statusRollsPerAttack: 0,
            forcedStatusApplicationsPerAttackByType: { slash: 2 },
            guaranteedForcedStatusApplicationsPerAttackByType: { slash: 2 },
            dotDamagePerAttackByType: { slash: 18 },
            dotDamagePerApplicationByType: { slash: 9 },
            dotSeedDamagePerApplicationByType: { slash: 9 },
            dotAccumulatorDamagePerApplicationByType: { slash: 0 },
        });
        // Zero, one and two critical projectiles leave 6, 4 and 2 Health.
        // Their first ticks deal 2, 3 and 2 after the Health cap.
        expect(result.directDamageByPool.health).toBeCloseTo(6, 9);
        expect(result.statusDamageByPool.health).toBeCloseTo(2.5, 9);
    });

    it("applies guaranteed Viral and Corrosive only after each hit with zero status chance", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1_000 },
            health: 100_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            statusProcWeightsByType: { impact: 1 },
            statusRollsPerAttack: 0,
            forcedStatusApplicationsPerAttackByType: { viral: 1, corrosive: 1 },
            guaranteedForcedStatusApplicationsPerAttackByType: { viral: 1, corrosive: 1 },
        });
        const expected = [0, 1, 2].reduce((sum, stacks) => {
            const strip = stacks === 0 ? 0 : 0.26 + 0.06 * (stacks - 1);
            const viral = stacks === 0 ? 1 : 2 + 0.25 * (stacks - 1);
            return sum + 1_000 * enemyArmorDamageMultiplier(2_700 * (1 - strip)) * viral;
        }, 0);
        expect(result.directDamageByPool.health).toBeCloseTo(expected, 9);
    });

    it("counts guaranteed Cold for later critical and Condition Overload hits", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 100_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 1,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            statusProcWeightsByType: { impact: 1 },
            statusRollsPerAttack: 0,
            forcedStatusApplicationsPerAttackByType: { cold: 1 },
            guaranteedForcedStatusApplicationsPerAttackByType: { cold: 1 },
            conditionOverloadDamagePerStatusBonus: 0.8,
        });
        // The second critical multiplier is 2.1 and CO adds 0.8 to base damage.
        expect(result.directDamageByPool.health).toBeCloseTo(200 + 100 * 2.1 * 1.8, 9);
    });

    it("keeps guaranteed Corrosive joint with random Viral across armored hits", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1_000 },
            health: 100_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            statusProcWeightsByType: { viral: 1, impact: 1 },
            statusRollsPerAttack: 1,
            forcedStatusApplicationsPerAttackByType: { corrosive: 1 },
            guaranteedForcedStatusApplicationsPerAttackByType: { corrosive: 1 },
        });
        const expected = 1_000 * enemyArmorDamageMultiplier(2_700) +
            1.5 * 1_000 * enemyArmorDamageMultiplier(2_700 * 0.74);
        expect(result.directDamageByPool.health).toBeCloseTo(expected, 9);
    });

    it("keeps a guaranteed Slash tick joint with a random Viral proc", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 2.75,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            maxDurationSeconds: 3,
            statusProcWeightsByType: { viral: 1, impact: 1 },
            statusRollsPerAttack: 1,
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            guaranteedForcedStatusApplicationsPerAttackByType: { slash: 1 },
            dotDamagePerAttackByType: { slash: 6 },
            dotDamagePerApplicationByType: { slash: 6 },
        });

        // The Viral half dies on the first tick. The other half needs two ticks.
        expect(result.timeToKillSeconds).toBeCloseTo(1.5, 10);
        expect(result.directDamageByPool.health).toBe(1);
        expect(result.statusDamageByPool.health).toBeCloseTo(1.75, 10);
    });

    it("retains the inducing critical hit for guaranteed Slash alongside random Viral", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 4.5,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            statusProcWeightsByType: { viral: 1, impact: 1 },
            statusRollsPerAttack: 1,
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            guaranteedForcedStatusApplicationsPerAttackByType: { slash: 1 },
            dotDamagePerAttackByType: { slash: 9 },
            dotDamagePerApplicationByType: { slash: 9 },
            dotSeedDamagePerApplicationByType: { slash: 9 },
            dotAccumulatorDamagePerApplicationByType: { slash: 0 },
        });

        // The four equally likely normal/critical and Viral/no-Viral histories
        // deliver 1, 2, 2 and 2.5 capped Slash damage at the first tick.
        expect(result.directDamageByPool.health).toBeCloseTo(1.5, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(1.875, 10);
    });

    it("counts a guaranteed status for later Condition Overload hits", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 10 },
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1,
            statusProcWeightsByType: { viral: 1, impact: 1 },
            statusRollsPerAttack: 1,
            forcedStatusApplicationsPerAttackByType: { slash: 1 },
            guaranteedForcedStatusApplicationsPerAttackByType: { slash: 1 },
            conditionOverloadDamagePerStatusBonus: 0.8,
        });

        // First hit 10. The second is 26 in the Impact branch (two
        // statuses), or 52 in the Viral branch (two statuses and ×2 Health).
        expect(result.directDamageByPool.health).toBeCloseTo(49, 10);
    });

    it("keeps correlated Viral and Slash proc outcomes through their first tick", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 4,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            attackIntervalSeconds: 2,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            statusProcWeightsByType: { viral: 1, slash: 1 },
            statusRollsPerAttack: 2,
            dotDamagePerAttackByType: { slash: 6 },
            dotDamagePerApplicationByType: { slash: 6 },
        });

        // Each projectile applies either Viral or Slash with equal chance.
        // Enumerating VV, VS, SV, and SS leaves the VV branch alive; the other
        // three branches each take 2 Slash damage at t=1. Viral doubles the
        // single Slash proc in VS/SV, while SS has two unamplified procs.
        expect(result.directDamageByPool.health).toBe(2);
        expect(result.statusDamageByPool.health).toBeCloseTo(1.5, 12);
        expect(result.statusApplicationsByType.viral).toBe(1);
        expect(result.statusApplicationsByType.slash).toBe(1);
        expect(result.timeToKillSeconds).toBeNull();
        expect(result.remainingPools.health).toBeCloseTo(0.5, 12);
    });

    it("retains Viral and Slash histories across attacks and same-time ticks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: 3,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 2,
            statusProcWeightsByType: { viral: 1, slash: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 6 },
            dotDamagePerApplicationByType: { slash: 6 },
        });

        // Four equally likely ordered status histories span the two attacks.
        // VV/VS die to the Viral-amplified second direct hit. SV/SS survive
        // that hit with 1 Health, then the first Slash tick kills at t=1; the
        // new Viral proc doubles the SV tick, which is capped to 1 Health.
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.health).toBe(2.5);
        expect(result.statusDamageByPool.health).toBeCloseTo(0.5, 12);
        expect(result.timeToKillSeconds).toBe(1);
        expect(result.remainingPools.health).toBe(0);
    });

    it("keeps multi-roll Viral, Corrosive, neutral status, and direct status bonuses joint", () => {
        const projectileCount = 3;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, impact: 1, viral: 1 },
            statusRollsPerAttack: projectileCount * 2,
            directDamagePerStatusBonus: 0.8,
        });

        const perProjectileStatusOutcomes = [
            { corrosive: 2, viral: 0, impact: 0, probability: 1 / 9 },
            { corrosive: 1, viral: 1, impact: 0, probability: 2 / 9 },
            { corrosive: 1, viral: 0, impact: 1, probability: 2 / 9 },
            { corrosive: 0, viral: 2, impact: 0, probability: 1 / 9 },
            { corrosive: 0, viral: 1, impact: 1, probability: 2 / 9 },
            { corrosive: 0, viral: 0, impact: 2, probability: 1 / 9 },
        ];
        let independentlyEnumeratedDamage = 0;
        for (let criticalMask = 0; criticalMask < 2 ** projectileCount; criticalMask++) {
            for (let statusCode = 0; statusCode < perProjectileStatusOutcomes.length ** projectileCount; statusCode++) {
                let remainingStatusCode = statusCode;
                let corrosiveStacks = 0;
                let viralStacks = 0;
                let statusMask = 0;
                let damage = 0;
                let probability = 1 / (2 ** projectileCount);
                for (let projectile = 0; projectile < projectileCount; projectile++) {
                    const statusOutcome = perProjectileStatusOutcomes[
                        remainingStatusCode % perProjectileStatusOutcomes.length
                    ]!;
                    remainingStatusCode = Math.floor(
                        remainingStatusCode / perProjectileStatusOutcomes.length,
                    );
                    probability *= statusOutcome.probability;
                    const armorStrip = corrosiveStacks <= 0
                        ? 0
                        : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                    const viralDamageMultiplier = viralStacks <= 0
                        ? 1
                        : 2 + 0.25 * (Math.min(10, viralStacks) - 1);
                    const distinctActiveStatuses = Number((statusMask & 1) !== 0) +
                        Number((statusMask & 2) !== 0) + Number((statusMask & 4) !== 0);
                    const statusDamageMultiplier = 1 + 0.8 * distinctActiveStatuses;
                    const criticalMultiplier = (criticalMask & (1 << projectile)) !== 0 ? 2 : 1;
                    damage += 100 * criticalMultiplier * statusDamageMultiplier * viralDamageMultiplier *
                        enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    corrosiveStacks = Math.min(10, corrosiveStacks + statusOutcome.corrosive);
                    viralStacks = Math.min(10, viralStacks + statusOutcome.viral);
                    if (statusOutcome.corrosive > 0) statusMask |= 1;
                    if (statusOutcome.viral > 0) statusMask |= 2;
                    if (statusOutcome.impact > 0) statusMask |= 4;
                }
                independentlyEnumeratedDamage += damage * probability;
            }
        }

        // Each pellet has 2 crit outcomes × 6 status-count outcomes. The
        // complete tree is 12 + 144 + 1,728 = 1,884 transitions.
        expect(independentlyEnumeratedDamage).toBeCloseTo(1324.0878303380414, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedDamage, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(2, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(2, 10);
        expect(result.statusApplicationsByType.impact).toBeCloseTo(2, 10);
    });

    it("does not alias the fractional status count just above six rolls per projectile", () => {
        const projectileCount = 2;
        const rollsPerProjectile = 6.0000000005;
        const fractionalRollChance = rollsPerProjectile - 6;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, viral: 1 },
            statusRollsPerAttack: projectileCount * rollsPerProjectile,
        });

        const binomialCoefficient = (trials: number, selected: number) => {
            let coefficient = 1;
            for (let index = 1; index <= selected; index++) {
                coefficient = coefficient * (trials - index + 1) / index;
            }
            return coefficient;
        };
        const directDamageAfterStacks = (corrosiveStacks: number, viralStacks: number) => {
            const armorStrip = corrosiveStacks <= 0
                ? 0
                : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
            const viralDamageMultiplier = viralStacks <= 0
                ? 1
                : 2 + 0.25 * (Math.min(10, viralStacks) - 1);
            return 100 * viralDamageMultiplier *
                enemyArmorDamageMultiplier(100 * (1 - armorStrip));
        };
        let expectedSecondProjectileDamage = 0;
        for (let corrosiveStacks = 0; corrosiveStacks <= 6; corrosiveStacks++) {
            const initialStatusProbability = binomialCoefficient(6, corrosiveStacks) / (2 ** 6);
            const viralStacks = 6 - corrosiveStacks;
            const statusAfterFirstProjectileDamage =
                (1 - fractionalRollChance) * directDamageAfterStacks(corrosiveStacks, viralStacks) +
                fractionalRollChance / 2 * directDamageAfterStacks(corrosiveStacks + 1, viralStacks) +
                fractionalRollChance / 2 * directDamageAfterStacks(corrosiveStacks, viralStacks + 1);
            expectedSecondProjectileDamage +=
                initialStatusProbability * statusAfterFirstProjectileDamage;
        }
        const independentlyEnumeratedDamage =
            100 * enemyArmorDamageMultiplier(100) + expectedSecondProjectileDamage;

        expect(independentlyEnumeratedDamage).toBeCloseTo(297.26588180359545, 12);
        expect(result.directDamageByPool.health).toBeCloseTo(independentlyEnumeratedDamage, 12);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(6.0000000005, 9);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(6.0000000005, 9);
    });

    it("keeps seven Corrosive/Viral status rolls per projectile joint within the state budget", () => {
        const projectileCount = 2;
        const rollsPerProjectile = 7;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: projectileCount,
            expectedDamageMultiplier: projectileCount,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
            statusProcWeightsByType: { corrosive: 1, viral: 1 },
            statusRollsPerAttack: projectileCount * rollsPerProjectile,
        });

        const binomialCoefficient = (trials: number, selected: number) => {
            let coefficient = 1;
            for (let index = 1; index <= selected; index++) {
                coefficient = coefficient * (trials - index + 1) / index;
            }
            return coefficient;
        };
        let expectedDamage = 100 * enemyArmorDamageMultiplier(100);
        for (let corrosiveStacks = 0; corrosiveStacks <= rollsPerProjectile; corrosiveStacks++) {
            const probability = binomialCoefficient(rollsPerProjectile, corrosiveStacks) /
                (2 ** rollsPerProjectile);
            const viralStacks = rollsPerProjectile - corrosiveStacks;
            const armorStrip = corrosiveStacks <= 0
                ? 0
                : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
            const viralMultiplier = viralStacks <= 0
                ? 1
                : 2 + 0.25 * (Math.min(10, viralStacks) - 1);
            expectedDamage += probability * 100 * viralMultiplier *
                enemyArmorDamageMultiplier(100 * (1 - armorStrip));
        }

        expect(expectedDamage).toBeCloseTo(309.46519098219375, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(7, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(7, 10);
    });

    it("keeps twelve-to-sixteen-pellet single-target Corrosive histories exact within the extended budget", () => {
        for (const projectileCount of [12, 13, 14, 15, 16]) {
            const result = simulateExpectedWeaponEncounter({
                damageByType: { impact: 100 },
                rawDamageByType: { impact: 100 },
                baseDamageTotal: 100,
                health: 10_000,
                shields: 0,
                overguard: 0,
                armor: 100,
                faction: "",
                attackIntervalSeconds: 1,
                maxAttacks: 1,
                maxDurationSeconds: 1,
                expectedProjectiles: projectileCount,
                expectedDamageMultiplier: projectileCount,
                projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
                statusProcWeightsByType: { corrosive: 1 },
                statusRollsPerAttack: projectileCount / 2,
            });

            let independentlyEnumeratedDamage = 0;
            for (let procMask = 0; procMask < 2 ** projectileCount; procMask++) {
                let corrosiveStacks = 0;
                let damage = 0;
                for (let pellet = 0; pellet < projectileCount; pellet++) {
                    const armorStrip = corrosiveStacks <= 0
                        ? 0
                        : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
                    damage += 100 * enemyArmorDamageMultiplier(100 * (1 - armorStrip));
                    if ((procMask & (1 << pellet)) !== 0) corrosiveStacks++;
                }
                independentlyEnumeratedDamage += damage / (2 ** projectileCount);
            }

            // Every projectile makes one binary proc roll. Independent mask
            // enumeration verifies order-sensitive armor changes, including
            // the 131,070-transition sixteen-pellet budget boundary.
            expect(
                result.directDamageByPool.health,
                `projectileCount=${projectileCount}`,
            ).toBeCloseTo(independentlyEnumeratedDamage, 8);
            expect(result.statusApplicationsByType.corrosive).toBeCloseTo(projectileCount / 2, 10);
        }
    });

    it("keeps the bounded fallback for seventeen-pellet Corrosive histories beyond the extended bound", () => {
        for (const projectileCount of [17]) {
            const result = simulateExpectedWeaponEncounter({
                damageByType: { impact: 100 },
                rawDamageByType: { impact: 100 },
                baseDamageTotal: 100,
                health: 10_000,
                shields: 0,
                overguard: 0,
                armor: 100,
                faction: "",
                attackIntervalSeconds: 1,
                maxAttacks: 1,
                maxDurationSeconds: 1,
                expectedProjectiles: projectileCount,
                expectedDamageMultiplier: projectileCount,
                projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
                statusProcWeightsByType: { corrosive: 1 },
                statusRollsPerAttack: projectileCount / 2,
            });

            // Seventeen binary proc rolls require 262,142 cumulative transitions,
            // so this profile intentionally keeps mean-field scoring.
            expect(result.directDamageByPool.health).toBeCloseTo(
                projectileCount * 100 * enemyArmorDamageMultiplier(100),
                10,
            );
            expect(result.statusApplicationsByType.corrosive).toBeCloseTo(projectileCount / 2, 10);
        }
    });

    it("applies multiple Corrosive rolls from one pellet to the next pellet", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { corrosive: 1 },
            statusRollsPerAttack: 4,
        });

        // Each pellet gets two guaranteed rolls. Both Corrosive stacks from
        // pellet one apply after that hit and reduce armor before pellet two.
        expect(result.directDamageByPool.health).toBeCloseTo(
            100 * enemyArmorDamageMultiplier(100) + 100 * enemyArmorDamageMultiplier(68),
            10,
        );
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(4, 10);
    });

    it("retains Corrosive stack-count probabilities across same-volley status types", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { corrosive: 1, radiation: 1 },
            statusRollsPerAttack: 4,
        });
        const armorWeightedDamageAfterFirstPellet =
            0.25 * enemyArmorDamageMultiplier(100) +
            0.5 * enemyArmorDamageMultiplier(74) +
            0.25 * enemyArmorDamageMultiplier(68);

        // Each of pellet one's two status rolls independently selects
        // Corrosive or Radiation. Preserve the 0/1/2 Corrosive stack counts
        // when scoring pellet two instead of using the mean strip.
        expect(result.directDamageByPool.health).toBeCloseTo(
            100 * enemyArmorDamageMultiplier(100) + 100 * armorWeightedDamageAfterFirstPellet,
            10,
        );
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(2, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(2, 10);
    });

    it("branches fractional multiple Corrosive rolls per pellet exactly", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 100,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { corrosive: 1 },
            statusRollsPerAttack: 3,
        });

        // Each pellet has one guaranteed Corrosive roll and a 50% chance of
        // a second. Pellet two therefore sees one stack half the time and two
        // stacks half the time.
        expect(result.directDamageByPool.health).toBeCloseTo(
            100 * enemyArmorDamageMultiplier(100) +
                50 * enemyArmorDamageMultiplier(74) +
                50 * enemyArmorDamageMultiplier(68),
            10,
        );
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(3, 10);
    });

    it("keeps critical and same-volley neutral-proc outcomes on one branch", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 300,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            critChance: 0.5,
            critMultiplier: 2,
            statusProcWeightsByType: { radiation: 1 },
            statusRollsPerAttack: 1,
            directDamagePerStatusBonus: 0.8,
        });

        // Three quarters of the critical/proc histories kill in the first
        // volley; the remaining quarter kills on the next attack.
        expect(result.timeToKillSeconds).toBeCloseTo(0.25, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(300, 10);
    });

    it("counts distinct neutral status types across successive pellets", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 500,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 1,
            expectedProjectiles: 3,
            expectedDamageMultiplier: 3,
            statusProcWeightsByType: { impact: 1, radiation: 1 },
            statusRollsPerAttack: 3,
            directDamagePerStatusBonus: 0.8,
        });

        // After two guaranteed rolls, half of the branches carry one distinct
        // status type and half carry two. The third pellet therefore deals
        // 180 or 260; the latter branches kill immediately, and the rest die
        // to their retained status history at the next attack.
        expect(result.timeToKillSeconds).toBeCloseTo(0.5, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(500, 10);
    });

    it("keeps fractional projectile presence attached to same-volley status branches", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 250,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            maxDurationSeconds: 2,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            projectileCountOutcomes: [
                { count: 1, probability: 0.5 },
                { count: 2, probability: 0.5 },
            ],
            statusProcWeightsByType: { radiation: 1 },
            statusRollsPerAttack: 0.75,
            directDamagePerStatusBonus: 0.8,
        });

        // The one/two-pellet branches share a 50% proc chance per pellet.
        // One quarter of histories dies on the first attack, five eighths on
        // the second, and the final eighth on the third.
        expect(result.timeToKillSeconds).toBeCloseTo(0.875, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(250, 10);
    });

    it("keeps Condition Overload on the pre-attack snapshot within multishot", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 1_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { radiation: 1 },
            statusRollsPerAttack: 1,
            conditionOverloadDamagePerStatusBonus: 0.8,
            directDamagePerStatusBonus: 0.8,
        });

        // Only the direct per-status bonus reacts to a preceding pellet in
        // this branch. Condition Overload still snapshots statuses at volley start.
        expect(result.directDamageByPool.health).toBeCloseTo(240, 10);
    });

    it("branches prior status types for multishot Galvanized damage", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            rawDamageByType: { impact: 100 },
            baseDamageTotal: 100,
            health: 730,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            maxDurationSeconds: 3,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { cold: 1, radiation: 1 },
            statusRollsPerAttack: 2,
            directDamagePerStatusBonus: 0.8,
        });

        // The first volley averages 320 damage and leaves one or two status
        // types with equal probability. The next volley deals 400 from the
        // one-type branch and 520 from the two-type branch, so only half the
        // histories die at 1s; the rest die at 2s.
        expect(result.timeToKillSeconds).toBeCloseTo(1.5, 10);
    });

    it("expires exact per-status bonus histories between attack windows", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 7,
            maxAttacks: 3,
            expectedProjectiles: 1,
            statusProcWeightsByType: { radiation: 1 },
            statusRollsPerAttack: 0.5,
            conditionOverloadDamagePerStatusBonus: 0.8,
        });

        // Each later hit has a 50% chance that its preceding attack left an
        // active Radiation status; the first proc has expired by attack three.
        expect(result.attacks).toBe(3);
        expect(result.directDamageByPool.health).toBeCloseTo(100 + 140 + 140, 10);
    });

    it("keeps Viral, Corrosive, and Slash tick outcomes on the same encounter branch", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1_000 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            attackIntervalSeconds: 1.5,
            maxAttacks: 2,
            maxDurationSeconds: 1.5,
            expectedProjectiles: 1,
            statusProcWeightsByType: { viral: 1, corrosive: 1, slash: 1 },
            statusRollsPerAttack: 0.5,
            dotDamagePerAttackByType: { slash: 60 },
            dotDamagePerApplicationByType: { slash: 60 },
        });
        const damageAtArmor = (armor: number) => 1_000 * enemyArmorDamageMultiplier(armor);
        const expectedFirstHit = damageAtArmor(2_700);
        const expectedSecondHit = 0.5 * damageAtArmor(2_700) +
            (1 / 6) * 2 * damageAtArmor(2_700) +
            (1 / 6) * damageAtArmor(2_700 * (1 - 0.26)) +
            (1 / 6) * damageAtArmor(2_700);

        // Slash is mutually exclusive with Viral and Corrosive on hit one.
        // Its first 10-damage tick lands before hit two only in the Slash branch.
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.health).toBeCloseTo(expectedFirstHit + expectedSecondHit, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(10 / 6, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(1 / 3, 10);
        expect(result.statusApplicationsByType.corrosive).toBeCloseTo(1 / 3, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(1 / 3, 10);
    });

    it("branches Corrosive armor by its discrete stack count across attacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1_000 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            maxDurationSeconds: 2,
            expectedProjectiles: 1,
            statusProcWeightsByType: { corrosive: 1 },
            statusRollsPerAttack: 0.5,
        });
        const damageAtStacks = (stacks: number) => {
            const strip = stacks > 0 ? 0.26 + 0.06 * (stacks - 1) : 0;
            return 1_000 * enemyArmorDamageMultiplier(2_700 * (1 - strip));
        };
        const expectedDamage = damageAtStacks(0) +
            0.5 * damageAtStacks(0) + 0.5 * damageAtStacks(1) +
            0.25 * damageAtStacks(0) + 0.5 * damageAtStacks(1) + 0.25 * damageAtStacks(2);

        expect(result.attacks).toBe(3);
        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 10);
    });

    it("stretches Heat armor-strip ramp timing with status duration", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            statusDurationMultiplier: 2,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
        });
        const expectedDamage = [0, 0.15, 0.3]
            .reduce((sum, strip) => sum + 100 * (1 - 0.9 * Math.sqrt(1 - strip)), 0);

        expect(result.attacks).toBe(3);
        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 10);
    });

    it("recovers Heat armor strip in stages after the refreshed status expires", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            attackIntervalSeconds: 10,
            maxAttacks: 2,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
        });
        const expectedDamage = 100 * (1 - 0.9) + 100 * (1 - 0.9 * Math.sqrt(0.7));

        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 10);
    });

    it("keeps Heat armor recovery stages separate at their boundaries", () => {
        const input = {
            damageByType: { impact: 100 }, health: 10_000, shields: 0, overguard: 0,
            armor: 2_700, faction: "", attackIntervalSeconds: 7.5, maxAttacks: 2,
            forcedStatusApplicationsPerAttackByType: { heat: 1 },
        };
        const damage = (strip: number) => 100 * (1 - 0.9 * Math.sqrt(1 - strip));
        expect(simulateExpectedWeaponEncounter({ ...input, attackIntervalSeconds: 7.5 - 5e-10 })
            .directDamageByPool.health).toBeCloseTo(damage(0) + damage(0.5), 10);
        expect(simulateExpectedWeaponEncounter(input).directDamageByPool.health)
            .toBeCloseTo(damage(0) + damage(0.4), 10);
    });

    it("reduces direct body-hit damage during the 0.1-second enemy Shield Gate", () => {
        const bodyHit = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.05,
            maxAttacks: 2,
        });
        const weakspotHit = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.05,
            maxAttacks: 2,
            enemyShieldGateHitMode: "weakspot",
        });
        const blockedAreaHit = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.05,
            maxAttacks: 2,
            enemyShieldGateHitMode: "blockedArea",
        });

        expect(bodyHit.directDamageByPool.health).toBeCloseTo(5, 10);
        expect(bodyHit.timeToKillSeconds).toBeNull();
        expect(weakspotHit.directDamageByPool.health).toBe(100);
        expect(weakspotHit.timeToKillSeconds).toBeCloseTo(0.05, 10);
        expect(blockedAreaHit.directDamageByPool.health).toBe(0);
        expect(blockedAreaHit.timeToKillSeconds).toBeNull();
    });

    it("models the enemy Shield Gate in direct-hit sequences and expires it at 0.1 seconds", () => {
        const bodyHit = simulateDirectAttackSequence({
            damageByType: { impact: 100 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.05,
        });
        const weakspotHit = simulateDirectAttackSequence({
            damageByType: { impact: 100 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.05,
            enemyShieldGateHitMode: "weakspot",
        });
        const blockedAreaHit = simulateDirectAttackSequence({
            damageByType: { impact: 100 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.05,
            enemyShieldGateHitMode: "blockedArea",
        });

        expect(bodyHit.attacksToKill).toBe(3);
        expect(bodyHit.timeToKillSeconds).toBeCloseTo(0.1, 10);
        expect(bodyHit.damageByPool).toEqual({ overguard: 0, shields: 100, health: 100 });
        expect(weakspotHit.attacksToKill).toBe(2);
        expect(weakspotHit.timeToKillSeconds).toBeCloseTo(0.05, 10);
        expect(blockedAreaHit.attacksToKill).toBe(3);
        expect(blockedAreaHit.timeToKillSeconds).toBeCloseTo(0.1, 10);
    });

    it.each([
        { interval: 0.1 - 5e-10, healthDamage: 5 },
        { interval: 0.1, healthDamage: 100 },
        { interval: 0.1 + 5e-10, healthDamage: 100 },
    ])("resolves the enemy Shield Gate boundary at $interval seconds", ({ interval, healthDamage }) => {
        const input = {
            damageByType: { impact: 100 }, health: 200, shields: 100, overguard: 0, armor: 0,
            faction: "", attackIntervalSeconds: interval, maxAttacks: 2,
        };
        expect(simulateExpectedWeaponEncounter(input).directDamageByPool.health).toBeCloseTo(healthDamage, 9);
        const sequence = simulateDirectAttackSequence(input);
        expect(sequence.attacksToKill).toBe(healthDamage === 5 ? 4 : 3);
        expect(sequence.timeToKillSeconds).toBeCloseTo(interval * (healthDamage === 5 ? 3 : 2), 12);
    });

    it("ends the enemy Shield Gate at 0.1 seconds and leaves scheduled status ticks ungated", () => {
        const atGateEnd = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.1,
            maxAttacks: 2,
        });
        const statusTick = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 100,
            shields: 100,
            overguard: 0,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            dotDamagePerAttackByType: { electricity: 20 },
            expectedStatusApplicationsPerAttackByType: { electricity: 1 },
        });

        expect(atGateEnd.directDamageByPool.health).toBe(100);
        expect(atGateEnd.timeToKillSeconds).toBeCloseTo(0.1, 10);
        expect(statusTick.statusDamageByPool.health).toBeCloseTo(20, 10);
    });

    it("applies Magnetic's forced Electricity proc when a previously affected target loses Shields", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { magnetic: 40 },
            health: 1_000,
            shields: 100,
            overguard: 0,
            maxShields: 100,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            statusProcWeightsByType: { magnetic: 1 },
            statusRollsPerAttack: 1,
        });

        // Attack one applies a Magnetic stack without breaking Shields. On the
        // next hit the stack amplifies damage, breaks Shields, and forces a
        // six-second Electricity proc worth 3% of maximum Shields.
        expect(result.directDamageByPool.shields).toBe(100);
        expect(result.statusDamageByPool.health).toBeCloseTo(3, 10);
        expect(result.statusApplicationsByType.magnetic).toBe(1);
        expect(result.statusApplicationsByType.electricity).toBe(1);
    });

    it("keeps bounded Magnetic stacks attached to the Shield-break histories they amplify", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 50 },
            health: 1_000,
            shields: 150,
            overguard: 0,
            maxShields: 150,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 10,
            statusProcWeightsByType: { magnetic: 1 },
            statusRollsPerAttack: 0.5,
        });
        // The first hit leaves Shields in every history. Half receive one
        // Magnetic proc. On hit two, those histories deal 100 Shield damage
        // and break the remaining Shields; the other half deal 50 and remain
        // eligible for another status roll. Each breaking history receives one
        // 4.5-damage Electricity proc, for 0.5 expected applications and 2.25
        // expected Health damage.
        expect(result.directDamageByPool.shields).toBeCloseTo(125, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(2.25, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(0.75, 10);
        expect(result.statusApplicationsByType.electricity).toBeCloseTo(0.5, 10);
    });

    it("sequences Magnetic eligibility and Shield-break procs within a multishot trigger", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 50 },
            health: 1_000,
            shields: 150,
            overguard: 0,
            maxShields: 150,
            armor: 0,
            faction: "",
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { magnetic: 1, radiation: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 0.1,
        });

        // The first projectile leaves 100 Shields and has a 1/4 chance to
        // apply Magnetic (one 1/2 status roll split across two equal weights).
        // That stack doubles the second projectile's Shield damage, breaking
        // Shields in exactly 1/4 of histories. Its post-hit status roll then
        // cannot select Magnetic, so Radiation is twice as likely there.
        // The retained break branch also owns the first Magnetic Electricity
        // tick: 1/4 * (3% of 150 / 6) = 0.1875 Health damage.
        expect(result.directDamageByPool.shields).toBeCloseTo(112.5, 10);
        expect(result.remainingPools.shields).toBeCloseTo(37.5, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(7 / 16, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(9 / 16, 10);
        expect(result.statusApplicationsByType.electricity).toBeCloseTo(0.25, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(0.1875, 10);
    });

    it("keeps lethal branches in exact Magnetic multishot histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 50 },
            health: 75,
            shields: 100,
            overguard: 0,
            maxShields: 100,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 3,
            expectedDamageMultiplier: 3,
            statusProcWeightsByType: { magnetic: 1, radiation: 1 },
            statusRollsPerAttack: 1,
            statusImmuneTypes: ["electricity"],
            enemyShieldGateHitMode: "weakspot",
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 0.1,
        });

        // Independent 50% crit outcomes give two surviving branches out of
        // eight. On the first projectile, a crit clears Shields; the next two
        // hits then remove all 75 Health. A normal first hit leaves 50 Shields,
        // which the second hit clears; the third hit leaves 25 Health only when
        // it is normal. Thus expected Health damage is
        // (1/2 * 75) + (1/2 * (1/2 * 50 + 1/2 * 75)) = 68.75, and expected
        // remaining Health is 1/4 * 25 = 6.25. Weakspot mode removes the
        // synthetic Shield-gate delay so the in-volley Health hits are visible.
        expect(result.directDamageByPool.shields).toBeCloseTo(100, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(68.75, 10);
        expect(result.remainingPools.health).toBeCloseTo(6.25, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(0, 10);
    });

    it("retains fractional Magnetic projectile histories through a pool break", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 50 },
            health: 75,
            shields: 100,
            overguard: 0,
            maxShields: 100,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 2.5,
            expectedDamageMultiplier: 2.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(2.5),
            statusProcWeightsByType: { magnetic: 1, radiation: 1 },
            statusRollsPerAttack: 1.25,
            statusImmuneTypes: ["electricity"],
            enemyShieldGateHitMode: "weakspot",
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 0.1,
        });

        // The floor/ceiling volley contains two or three 50-damage projectiles
        // with equal probability. Both two-projectile histories consume the
        // 100 Shields; the three-projectile histories deal one further hit to
        // Health, for 25 expected Health damage. Across the conditioned status
        // histories, an early Magnetic proc has 1/4 expected applications even
        // though the target has no Shields after the volley.
        expect(result.directDamageByPool.shields).toBeCloseTo(100, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(25, 10);
        expect(result.remainingPools.shields).toBeCloseTo(0, 10);
        expect(result.remainingPools.health).toBeCloseTo(50, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(0.25, 10);
        expect(result.statusApplicationsByType.radiation).toBeCloseTo(1, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("carries fractional Magnetic and Viral histories through an in-volley Shield break", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 50 },
            health: 300,
            shields: 100,
            overguard: 0,
            maxShields: 100,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 2.5,
            expectedDamageMultiplier: 2.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(2.5),
            statusProcWeightsByType: { magnetic: 1, viral: 1 },
            statusRollsPerAttack: 2.5,
            statusImmuneTypes: ["electricity"],
            enemyShieldGateHitMode: "weakspot",
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 0.1,
        });

        // The canonical floor/ceiling split gives two or three 50-damage
        // projectiles with equal probability. In the three-projectile branch,
        // the first proc is Magnetic or Viral; the second hit breaks Shields
        // and can only proc Viral, so the final Health hit sees one or two
        // Viral stacks (2× or 2.25× damage). The resulting Health expectation
        // is (100 + 112.5) / 4 = 53.125. Viral must therefore remain attached
        // to the same projectile and pool history as the Magnetic break.
        expect(result.directDamageByPool.shields).toBeCloseTo(100, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(53.125, 10);
        expect(result.remainingPools.shields).toBeCloseTo(0, 10);
        expect(result.remainingPools.health).toBeCloseTo(246.875, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(0.5, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(2, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("retains within-volley Viral stacks on the exact fractional pool histories of later attacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 50 },
            health: 300,
            shields: 100,
            overguard: 0,
            maxShields: 100,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 2.5,
            expectedDamageMultiplier: 2.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(2.5),
            statusProcWeightsByType: { magnetic: 1, viral: 1 },
            statusRollsPerAttack: 2.5,
            statusImmuneTypes: ["electricity"],
            enemyShieldGateHitMode: "weakspot",
            attackIntervalSeconds: 1,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1.1,
        });

        // The first volley contributes 53.125 Health damage as enumerated in
        // the preceding oracle. Its branch-local Viral stacks amplify hits in
        // the next volley before that volley applies its own Viral procs.
        expect(result.attacks).toBe(2);
        expect(result.directDamageByPool.shields).toBeCloseTo(100, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(281.25, 10);
        expect(result.totalDamage).toBeCloseTo(381.25, 10);
        expect(result.remainingPools.health).toBeCloseTo(18.75, 10);
        expect(result.timeToKillSeconds).toBeNull();
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(0.5, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(4, 10);
    });

    it("keeps mixed Magnetic and Viral roll outcomes exclusive across Shield breaks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 74 },
            health: 1_000,
            shields: 150,
            overguard: 0,
            maxShields: 150,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 2,
            statusProcWeightsByType: { magnetic: 1, viral: 1 },
            statusRollsPerAttack: 1,
        });

        // Each attack's guaranteed roll selects Magnetic or Viral with equal
        // probability. On attack two, only histories that selected Magnetic
        // on attack one have enough Shield damage to break the remaining 76;
        // averaging the Magnetic stack into every history incorrectly makes
        // every branch break Shields.
        expect(result.directDamageByPool.shields).toBeCloseTo(149, 10);
        expect(result.remainingPools.shields).toBeCloseTo(1, 10);
        // The half of histories that break Shields also apply Viral after the
        // break, amplifying the two in-window Electricity ticks to 1.5 total.
        expect(result.statusDamageByPool.health).toBeCloseTo(1.5, 10);
        expect(result.statusApplicationsByType.electricity).toBeCloseTo(0.5, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(0.75, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(1.25, 10);
    });

    it("keeps Magnetic stacks and configured Slash outcomes on the same Shield histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 74 },
            health: 1_000,
            shields: 150,
            overguard: 0,
            maxShields: 150,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 0.5,
            maxAttacks: 2,
            maxDurationSeconds: 1.5,
            statusProcWeightsByType: { magnetic: 1, slash: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 12 },
            dotDamagePerApplicationByType: { slash: 12 },
        });

        // The first weighted roll selects Magnetic or Slash with equal
        // probability. Only the Magnetic half doubles the next hit against
        // Shields and breaks the remaining 76; in the Slash half, the next
        // hit leaves two Shields and can still select either status. A later
        // Slash tick can break those final two Shields in the branch that also
        // gained Magnetic, creating a second correctly timed Electricity stream.
        expect(result.directDamageByPool.shields).toBeCloseTo(149, 10);
        expect(result.remainingPools.shields).toBeCloseTo(0, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(0.75, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(1.25, 10);
        expect(result.statusApplicationsByType.electricity).toBeCloseTo(0.75, 10);
        expect(result.statusDamageByPool.shields).toBeCloseTo(1, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(2.4375, 10);
    });

    it("preserves direct damage when mixed Magnetic/DoT histories exceed the transition budget", () => {
        const input = {
            damageByType: { impact: 25 },
            health: 1_000,
            shields: 37.5,
            overguard: 0,
            maxShields: 37.5,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 4,
            expectedDamageMultiplier: 4,
            statusProcWeightsByType: { magnetic: 1, slash: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 0.5,
            maxAttacks: 3,
            maxDurationSeconds: 3,
        } as const;
        const withoutConfiguredDot = simulateExpectedWeaponEncounter(input);
        const withConfiguredDot = simulateExpectedWeaponEncounter({
            ...input,
            dotDamagePerAttackByType: { slash: 8 },
            dotDamagePerApplicationByType: { slash: 8 },
        });

        // The first volley is capped at 37.5 Shields. Two later volleys each
        // deal 4 × 25 × 1.5 expected direct damage to Health. Tracking Slash
        // ticks must not drop the third direct hit when its joint state space
        // forces the per-event pool transition to collapse.
        expect(withConfiguredDot.attacks).toBe(3);
        expect(withoutConfiguredDot.directDamageByPool.shields).toBeCloseTo(37.5, 10);
        expect(withConfiguredDot.directDamageByPool.shields).toBeCloseTo(37.5, 10);
        expect(withoutConfiguredDot.directDamageByPool.health).toBeCloseTo(300, 10);
        expect(withConfiguredDot.directDamageByPool.health).toBeCloseTo(300, 10);
        expect(withConfiguredDot.directDamageByPool.health).toBeCloseTo(
            withoutConfiguredDot.directDamageByPool.health,
            10,
        );
        expect(withConfiguredDot.statusApplicationsByType.slash).toBeCloseTo(3, 10);
        expect(withConfiguredDot.statusDamageByPool.health).toBeCloseTo(28 / 3, 10);
    });

    it.each([
        [2, 1],
        [2, 2],
        [4, 1],
        [4, 2],
        [4, 3],
        [4, 4],
        [4, 6],
        [8, 1],
        [8, 2],
        [8, 3],
        [8, 4],
        [8, 6],
        [12, 1],
        [12, 2],
        [12, 3],
        [12, 4],
        [12, 6],
    ])("keeps Magnetic/Slash DoT from changing direct pool damage (%i projectiles, %i rolls)", (
        projectiles,
        statusRolls,
    ) => {
        const input = {
            damageByType: { impact: 25 },
            health: 1_000_000,
            shields: 37.5,
            overguard: 0,
            maxShields: 37.5,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: projectiles,
            expectedDamageMultiplier: projectiles,
            statusProcWeightsByType: { magnetic: 1, slash: 1 },
            statusRollsPerAttack: statusRolls,
            attackIntervalSeconds: 0.5,
            maxAttacks: 3,
            maxDurationSeconds: 3,
        } as const;
        const withoutConfiguredDot = simulateExpectedWeaponEncounter(input);
        const withConfiguredDot = simulateExpectedWeaponEncounter({
            ...input,
            dotDamagePerAttackByType: { slash: 8 },
            dotDamagePerApplicationByType: { slash: 8 },
        });

        // The large Health pool avoids hit caps. Slash ticks can reduce Health,
        // but they cannot alter direct damage or the Shield pool's Magnetic
        // history, so every direct pool total must match exactly by expectation.
        for (const pool of ["overguard", "shields", "health"] as const) {
            expect(withConfiguredDot.directDamageByPool[pool]).toBeCloseTo(
                withoutConfiguredDot.directDamageByPool[pool],
                10,
            );
        }
    });

    it("keeps Magnetic break procs attached to the hit-history branch that breaks Shields", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000,
            shields: 200,
            overguard: 0,
            maxShields: 200,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            statusProcWeightsByType: { magnetic: 1 },
            statusRollsPerAttack: 1,
        });

        // Half the histories break Shields on the first hit, before Magnetic
        // is applied. The remaining half break on hit two with Magnetic active.
        // Only that latter branch receives the 3%-of-maximum-Shields proc.
        expect(result.statusDamageByPool.health).toBeCloseTo(3, 10);
        expect(result.statusApplicationsByType.electricity).toBeCloseTo(0.5, 10);
    });

    it("keeps separate Magnetic break proc streams on histories that break Shields at different times", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 300 },
            health: 100_000,
            shields: 1_000,
            overguard: 0,
            maxShields: 1_000,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            attackIntervalSeconds: 1,
            maxAttacks: 3,
            statusProcWeightsByType: { magnetic: 1 },
            statusRollsPerAttack: 1,
        });

        // The first hit can break Shields before Magnetic is active. Of the
        // remaining histories, 75% break on hit two and 25% on hit three.
        // Those proc streams have different start times and stack counts.
        expect(result.statusDamageByPool.health).toBeCloseTo(37.5, 10);
        expect(result.statusApplicationsByType.electricity).toBeCloseTo(1.25, 10);
    });

    it("averages critical pool caps and break probability across discrete hit histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { magnetic: 150 },
            health: 1_000,
            shields: 1_200,
            overguard: 0,
            maxShields: 1_200,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 5,
            statusProcWeightsByType: { magnetic: 1 },
            statusRollsPerAttack: 1,
            attackIntervalSeconds: 2,
            maxAttacks: 2,
            maxDurationSeconds: 10,
        });

        // The first hit leaves 750 average Shields. On the second hit the
        // Magnetic multiplier creates 300-or-1,500 damage outcomes. The
        // expected capped hit is 525 with a 50% pool-break probability.
        expect(result.directDamageByPool.shields).toBeCloseTo(975, 10);
        expect(result.remainingPools.shields).toBeCloseTo(225, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(18, 10);
        expect(result.statusApplicationsByType.electricity).toBeCloseTo(0.5, 10);
    });

    it("retains critical-hit pool states between repeated attacks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 10_000,
            shields: 500,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            maxDurationSeconds: 2,
        });

        // Two independent hits deal 100 or 300 damage to Shields. Across the
        // four histories, total Shield damage is 200/400/400/500, averaging
        // 375. Collapsing Shields to 300 after hit one incorrectly scores 400.
        expect(result.directDamageByPool.shields).toBeCloseTo(375, 10);
        expect(result.remainingPools.shields).toBeCloseTo(125, 10);
    });

    it("keeps single-status Viral stack histories across repeated-hit Health caps", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 70,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { viral: 1 },
            statusRollsPerAttack: 0.5,
            attackIntervalSeconds: 0.5,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 0.5,
        });

        // First-hit Viral is present on half the histories. The second hit
        // deals 25 damage without Viral, or 50 capped to the 45 Health left
        // with Viral: 25 + (25 + 45) / 2 = 60 expected direct damage. Applying
        // the 50% mean Viral bonus before the cap incorrectly scores 62.5.
        expect(result.directDamageByPool.health).toBeCloseTo(60, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(1, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps Viral Health-cap histories with static non-Tau status rolls", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 70,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { viral: 1, corrosive: 1 },
            statusRollsPerAttack: 0.5,
            attackIntervalSeconds: 0.5,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 0.5,
        });

        // Viral is selected on each roll with 50% weight, so the first hit
        // applies it on 25% of histories. Corrosive has no armor to strip, but
        // confirms this branch works with a second static status type present.
        expect(result.directDamageByPool.health).toBeCloseTo(55, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(0.5, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("keeps Viral and Slash outcomes correlated when one weighted roll selects a status", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 70,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { viral: 1, slash: 1 },
            statusRollsPerAttack: 0.5,
            attackIntervalSeconds: 1.5,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1.5,
            dotDamagePerAttackByType: { slash: 60 },
            dotDamagePerApplicationByType: { slash: 60 },
        });

        // The first weighted roll selects Viral, Slash, or no proc with
        // probability 0.25/0.25/0.5. Viral on hit one boosts hit two and
        // defeats this target; Slash on hit one ticks before hit two for 10.
        // Independent Viral/Slash marginals invent a history
        // containing both effects and undercount the capped Slash damage.
        expect(result.directDamageByPool.health).toBeCloseTo(55, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(2.5, 10);
        expect(result.remainingPools.health).toBeCloseTo(12.5, 10);
        expect(result.timeToKillSeconds).toBeNull();
    });

    it("weights Viral procs per retained pool history when Magnetic becomes ineffective", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 1_000,
            shields: 37.5,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { viral: 1, magnetic: 1 },
            statusRollsPerAttack: 0.5,
            statusStackCaps: { magnetic: 0 },
            attackIntervalSeconds: 1,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1,
        });

        // The first critical hit breaks Shields in half of the exact histories.
        // Viral therefore has 50% of the eligible proc weight on those histories,
        // but all of the eligible weight on the other half. The next hit's
        // expected Viral multiplier is consequently higher than the multiplier
        // computed from the conditional mean Shield pool.
        expect(result.statusApplicationsByType.viral).toBeCloseTo(0.875, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(28.125, 10);
    });

    it("conditions multishot Magnetic/Viral outcomes on each retained defense-pool history", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 100_000,
            shields: 62.5,
            overguard: 0,
            maxShields: 62.5,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { magnetic: 1, viral: 1 },
            statusRollsPerAttack: 2,
            statusImmuneTypes: ["electricity"],
            attackIntervalSeconds: 1,
            attackCountLimit: 2,
            maxAttacks: 2,
            maxDurationSeconds: 1,
        });

        // The exact two-attack histories now carry each projectile's Viral
        // stacks forward within its volley as well as across attacks. Critical
        // outcomes, Magnetic eligibility, and Viral applications remain
        // correlated with the Shield pool on every hit; the previous score
        // used an attack-end Viral estimate and is no longer the oracle.
        expect(result.directDamageByPool.shields).toBeCloseTo(62.5, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(147.041015625, 10);
        expect(result.remainingPools.shields).toBeCloseTo(0, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(0.5625, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(3.4375, 10);
    });

    it("conditions fractional multishot Magnetic/Viral outcomes on each retained pool history", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 10_000,
            shields: 37.5,
            overguard: 0,
            maxShields: 37.5,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(1.5),
            statusProcWeightsByType: { magnetic: 1, viral: 1 },
            statusRollsPerAttack: 1.5,
            statusImmuneTypes: ["electricity"],
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 0.25,
        });

        // Both branches apply the first status while Shields remain, so the
        // expected Magnetic count is 0.5 across the two weighted histories.
        // Only the two-projectile branch gets a second roll after its hit
        // breaks Shields, and that roll is Viral, for one expected Viral proc.
        expect(result.directDamageByPool.shields).toBeCloseTo(31.25, 10);
        // The two-projectile branch breaks Shields and the encounter model's
        // shield gate blocks the overflow from reaching Health.
        expect(result.directDamageByPool.health).toBeCloseTo(0, 10);
        expect(result.remainingPools.shields).toBeCloseTo(6.25, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(0.5, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(1, 10);
    });

    it("keeps fractional Magnetic and Slash proc histories attached to DoT ticks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 1_000,
            shields: 37.5,
            overguard: 0,
            maxShields: 37.5,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(1.5),
            statusProcWeightsByType: { magnetic: 1, slash: 1 },
            statusRollsPerAttack: 1.5,
            statusImmuneTypes: ["electricity"],
            dotDamagePerAttackByType: { slash: 12 },
            dotDamagePerApplicationByType: { slash: 12 },
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });
        // The one-projectile half leaves 12.5 Shields and splits its roll
        // between Magnetic and Slash. The two-projectile half breaks Shields
        // before status selection, so its two rolls both become Slash. These
        // proc counts stay attached to their corresponding DoT histories.
        expect(result.directDamageByPool.shields).toBeCloseTo(31.25, 10);
        expect(result.directDamageByPool.health).toBeCloseTo(0, 10);
        expect(result.remainingPools.shields).toBeCloseTo(5.75, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(0.25, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(1.25, 10);
        expect(result.statusDamageByPool.shields).toBeCloseTo(0.5, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(2, 10);
    });

    it("keeps fractional Magnetic, Viral, and Slash histories joint through a Viral-amplified tick", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 1_000,
            shields: 37.5,
            overguard: 0,
            maxShields: 37.5,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(1.5),
            statusProcWeightsByType: { magnetic: 1, viral: 1, slash: 1 },
            statusRollsPerAttack: 1.5,
            statusImmuneTypes: ["electricity"],
            dotDamagePerAttackByType: { slash: 12 },
            dotDamagePerApplicationByType: { slash: 12 },
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // The 1-projectile half retains Magnetic/Viral/Slash as equally likely
        // outcomes while Shields remain; the 2-projectile half breaks Shields,
        // disables Magnetic, and independently rolls Viral or Slash twice.
        // Each Slash application contributes 2 damage on its first of six
        // ticks. In the poolless branch, Viral and Slash outcomes are joint:
        // mixed outcomes deal 4 tick damage (one Slash × 2 × 2 Viral bonus),
        // while two Slash outcomes also deal 4 without Viral. This yields
        // 1/3 Shield tick damage and 1.5 Health tick damage in expectation.
        expect(result.directDamageByPool.shields).toBeCloseTo(31.25, 10);
        expect(result.remainingPools.shields).toBeCloseTo(37.5 - 31.25 - 1 / 3, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(1 / 6, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(2 / 3, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(2 / 3, 10);
        expect(result.statusDamageByPool.shields).toBeCloseTo(1 / 3, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(1.5, 10);
    });

    it("keeps multiple fractional DoT types attached to Magnetic and Viral histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 1_000,
            shields: 37.5,
            overguard: 0,
            maxShields: 37.5,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 2,
            expectedProjectiles: 1.5,
            expectedDamageMultiplier: 1.5,
            projectileCountOutcomes: getDiscreteProjectileCountOutcomes(1.5),
            statusProcWeightsByType: { magnetic: 1, viral: 1, slash: 1, toxin: 1 },
            statusRollsPerAttack: 1.5,
            statusImmuneTypes: ["electricity"],
            dotDamagePerAttackByType: { slash: 12, toxin: 12 },
            dotDamagePerApplicationByType: { slash: 12, toxin: 12 },
            attackIntervalSeconds: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // With one projectile, each of Magnetic/Viral/Slash/Toxin has 1/4
        // weight. With two projectiles, Shields are gone and each roll can
        // select Viral/Slash/Toxin. Toxin DoT bypasses Shields; Viral boosts
        // the Health ticks only on histories that also received Viral.
        expect(result.directDamageByPool.shields).toBeCloseTo(31.25, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(1 / 8, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(11 / 24, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(11 / 24, 10);
        expect(result.statusApplicationsByType.toxin).toBeCloseTo(11 / 24, 10);
        expect(result.statusDamageByPool.shields).toBeCloseTo(1 / 4, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(73 / 36, 10);
        expect(result.remainingPools.shields).toBeCloseTo(6, 10);
        expect(result.remainingPools.health).toBeCloseTo(1_000 - 73 / 36, 10);
    });

    it("keeps Toxin and Viral rolls correlated when Tau changes the status-roll path", () => {
        const statusTypes = [
            "impact", "puncture", "slash", "heat", "cold", "electricity", "toxin",
            "blast", "radiation", "gas", "corrosive", "viral", "void", "tau",
        ] as const;
        const rollsPerProjectile = 3;
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 15,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: Object.fromEntries(statusTypes.map((type) => [type, 1])),
            statusRollsPerAttack: rollsPerProjectile * 2,
            statusImmuneTypes: ["magnetic"],
            dotDamagePerAttackByType: { toxin: 5 },
            dotDamagePerApplicationByType: { toxin: 5 },
            toxinBypassesShields: true,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            attackCountLimit: 1,
            maxDurationSeconds: 1.1,
        });

        const factorial = (value: number) => {
            let product = 1;
            for (let factor = 2; factor <= value; factor++) product *= factor;
            return product;
        };
        const typeProbability = 1 / statusTypes.length;
        const baseOutcomes: Array<{
            toxin: number;
            viral: number;
            tau: number;
            probability: number;
        }> = [];
        for (let toxin = 0; toxin <= rollsPerProjectile; toxin++) {
            for (let viral = 0; viral <= rollsPerProjectile - toxin; viral++) {
                for (let tau = 0; tau <= rollsPerProjectile - toxin - viral; tau++) {
                    const other = rollsPerProjectile - toxin - viral - tau;
                    baseOutcomes.push({
                        toxin,
                        viral,
                        tau,
                        probability: factorial(rollsPerProjectile) /
                            (factorial(toxin) * factorial(viral) * factorial(tau) * factorial(other)) *
                            typeProbability ** (toxin + viral + tau) *
                            ((statusTypes.length - 3) / statusTypes.length) ** other,
                    });
                }
            }
        }
        let expectedFirstTickDamage = 0;
        let expectedToxinApplications = 0;
        let expectedViralApplications = 0;
        let expectedTauApplications = 0;
        for (const firstProjectile of baseOutcomes) {
            // Three base rolls gain 10% status chance per Tau stack from the
            // first projectile; the fractional bonus cannot add Tau itself.
            const fractionalBonusRoll = rollsPerProjectile * 0.1 * firstProjectile.tau;
            const bonusOutcomes = [
                { toxin: 0, viral: 0, probability: 1 - 2 * fractionalBonusRoll * typeProbability },
                { toxin: 1, viral: 0, probability: fractionalBonusRoll * typeProbability },
                { toxin: 0, viral: 1, probability: fractionalBonusRoll * typeProbability },
            ];
            for (const secondProjectile of baseOutcomes) {
                for (const bonus of bonusOutcomes) {
                    const probability = firstProjectile.probability *
                        secondProjectile.probability * bonus.probability;
                    const toxin = firstProjectile.toxin + secondProjectile.toxin + bonus.toxin;
                    const viral = firstProjectile.viral + secondProjectile.viral + bonus.viral;
                    const tau = firstProjectile.tau + secondProjectile.tau;
                    const viralMultiplier = viral > 0 ? 2 + 0.25 * (viral - 1) : 1;
                    expectedFirstTickDamage += (5 / 6) * toxin * viralMultiplier * probability;
                    expectedToxinApplications += toxin * probability;
                    expectedViralApplications += viral * probability;
                    expectedTauApplications += tau * probability;
                }
            }
        }

        // Each projectile has three base rolls among 14 non-Magnetic status
        // weights. Tau on projectile one adds up to 0.9 fractional rolls to
        // projectile two. Enumerate those histories so the first Toxin tick
        // uses the Viral count from the same history, not independent means.
        expect(result.statusApplicationsByType.toxin).toBeCloseTo(expectedToxinApplications, 12);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(expectedViralApplications, 12);
        expect(result.statusApplicationsByType.tau).toBeCloseTo(expectedTauApplications, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(expectedFirstTickDamage, 12);
    });

    it("applies Viral to Toxin's final tick at their shared expiry time", () => {
        const statusTypes = [
            "impact", "puncture", "slash", "heat", "cold", "electricity", "toxin",
            "blast", "radiation", "gas", "corrosive", "viral", "void", "tau",
        ] as const;
        const input = {
            damageByType: {},
            health: 100,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: Object.fromEntries(statusTypes.map((type) => [type, 1])),
            statusRollsPerAttack: 6,
            statusImmuneTypes: ["magnetic"],
            dotDamagePerAttackByType: { toxin: 5 },
            dotDamagePerApplicationByType: { toxin: 5 },
            toxinBypassesShields: true,
            attackIntervalSeconds: 1,
            maxAttacks: 1,
            attackCountLimit: 1,
        } as const;
        const fiveTicks = simulateExpectedWeaponEncounter({ ...input, maxDurationSeconds: 5.1 });
        const sixTicks = simulateExpectedWeaponEncounter({ ...input, maxDurationSeconds: 6.1 });
        const cappedTarget = simulateExpectedWeaponEncounter({
            ...input,
            health: 10,
            maxDurationSeconds: 6.1,
        });
        // Independent enumeration of the 1,200 Tau/Toxin/Viral status outcomes
        // gives 0.478129984181154 damage per Toxin tick. Viral and Toxin both
        // expire at t=6, so the sixth tick must still receive that multiplier.
        const exactFirstTickDamage = 0.47812998418115416;

        expect(fiveTicks.statusDamageByPool.health).toBeCloseTo(exactFirstTickDamage * 5, 10);
        expect(sixTicks.statusDamageByPool.health).toBeCloseTo(exactFirstTickDamage * 6, 10);
        expect(
            sixTicks.statusDamageByPool.health - fiveTicks.statusDamageByPool.health,
        ).toBeCloseTo(exactFirstTickDamage, 10);
        expect(sixTicks.remainingPools.health).toBeCloseTo(100 - exactFirstTickDamage * 6, 10);
        expect(sixTicks.timeToKillSeconds).toBeNull();
        // The same 1,200 histories with a 10-Health target cap produce
        // 2.628006303632601 expected damage, including branches killed by DoT.
        expect(cappedTarget.statusDamageByPool.health).toBeCloseTo(2.628006303632601, 10);
        expect(cappedTarget.remainingPools.health).toBeCloseTo(7.371993696367399, 10);
    });

    it("retains each projectile's critical seed across multiple DoT types and pool caps", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 80,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { slash: 1, toxin: 1 },
            statusRollsPerAttack: 2,
            dotDamagePerAttackByType: { slash: 12, toxin: 24 },
            dotDamagePerApplicationByType: { slash: 12, toxin: 24 },
            attackIntervalSeconds: 2,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // With no crits (25% of volleys), 30 Health remains and the two normal
        // seeds deal 4 first-tick damage in expectation. With one crit (50%),
        // 5 Health remains; the four equally likely Slash/Toxin assignments
        // cap at 4, 5, 5, and 5 damage after applying their own source seed.
        // Two crits (25%) kill the target before either DoT is scheduled. The
        // exact expectation is 70 direct damage, 3.375 tick damage, and 6.625
        // remaining Health. Status-application reporting retains the expected
        // attack rolls even when a hit-history branch dies during the volley.
        expect(result.directDamageByPool.health).toBeCloseTo(70, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(1, 10);
        expect(result.statusApplicationsByType.toxin).toBeCloseTo(1, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(3.375, 10);
        expect(result.remainingPools.health).toBeCloseTo(6.625, 10);
    });

    it("weights multi-projectile status sequences per retained pool history", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 1_000,
            shields: 62.5,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { viral: 1, slash: 1, magnetic: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { slash: 2_400 },
            dotDamagePerApplicationByType: { slash: 2_400 },
            attackIntervalSeconds: 5,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 0.25,
        });

        // Two projectile hits leave Shields in one quarter of the exact damage
        // histories. Status weighting is fixed to each history's post-hit pool
        // class for this bounded attack sequence: Viral and Slash each receive
        // 1/3 of that quarter and 1/2 of the poolless three quarters.
        expect(result.directDamageByPool.shields).toBeCloseTo(59.375, 10);
        expect(result.remainingPools.shields).toBeCloseTo(3.125, 10);
        expect(result.statusApplicationsByType.viral).toBeCloseTo(11 / 24, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(11 / 24, 10);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(1 / 12, 10);
        expect(result.statusDamageByPool.health).toBe(0);
    });

    it("keeps multi-projectile critical seeds in pool-conditioned Slash histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 100_000,
            shields: 62.5,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            statusProcWeightsByType: { slash: 1, magnetic: 1 },
            statusRollsPerAttack: 1,
            statusImmuneTypes: ["electricity"],
            dotDamagePerAttackByType: { slash: 8 },
            dotDamagePerApplicationByType: { slash: 8 },
            attackIntervalSeconds: 5,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1.1,
        });

        // The poolless histories all contain at least one direct critical hit.
        // Conditioning each Slash proc on its source projectile's normalized
        // crit seed raises the exact Health tick from 1 to 10/9 damage.
        expect(result.directDamageByPool.shields).toBeCloseTo(59.375, 10);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(0.875, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(10 / 9, 10);
    });

    it("keeps pool-conditioned Viral and Slash outcomes joint through a capped tick", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 25 },
            health: 100,
            shields: 37.5,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 2,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            statusProcWeightsByType: { viral: 1, slash: 1, magnetic: 1 },
            statusRollsPerAttack: 1,
            statusImmuneTypes: ["electricity"],
            dotDamagePerAttackByType: { slash: 2_400 },
            dotDamagePerApplicationByType: { slash: 2_400 },
            attackIntervalSeconds: 10,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 1,
        });

        // The critical hit leaves two equally likely pool histories: Shields
        // remain and Magnetic can proc, or Shields are gone and the Viral/Slash
        // weights renormalize. Slash is therefore selected on 5/12 of all
        // histories, not the 1/3 predicted from the mean Shield pool. Its first
        // 120-damage tick is capped against each history's active pool: 12.5
        // Shields in the retained-Shield branch and 100 Health otherwise.
        expect(result.statusApplicationsByType.viral).toBeCloseTo(5 / 12, 12);
        expect(result.statusApplicationsByType.slash).toBeCloseTo(5 / 12, 12);
        expect(result.statusApplicationsByType.magnetic).toBeCloseTo(1 / 6, 12);
        expect(result.statusDamageByPool.shields).toBeCloseTo(12.5 / 6, 12);
        expect(result.statusDamageByPool.health).toBeCloseTo(25, 12);
        expect(result.remainingPools.shields).toBeCloseTo(25 / 6, 12);
        expect(result.remainingPools.health).toBeCloseTo(75, 12);
    });

    it("returns probability-weighted kill time across all retained hit histories", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 500,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            attackIntervalSeconds: 1,
            maxAttacks: 20,
            maxDurationSeconds: 20,
        });

        // Across independent 100/300 damage hits, histories kill at 1/2/3/4s
        // with probabilities 0.25/0.625/0.0625/0.0625.
        expect(result.timeToKillSeconds).toBeCloseTo(1.9375, 10);
        expect(result.attacks).toBe(5);
        expect(result.directDamageByPool.health).toBeCloseTo(500, 10);
        expect(result.remainingPools.health).toBe(0);
    });

    it("preserves capped binomial damage when many exact pools share histories", () => {
        const attacks = 11;
        const health = 1_500;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0.5,
            critMultiplier: 3,
            attackIntervalSeconds: 1,
            maxAttacks: attacks,
            maxDurationSeconds: attacks,
        });

        // Each hit independently deals 100 or 300. All paths with the same
        // number of critical hits share an exact pool before the Health cap.
        let coefficient = 1;
        let expectedDamage = 0;
        for (let criticalHits = 0; criticalHits <= attacks; criticalHits++) {
            expectedDamage += coefficient / 2 ** attacks * Math.min(health, 100 * attacks + 200 * criticalHits);
            coefficient = coefficient * (attacks - criticalHits) / (criticalHits + 1);
        }
        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 9);
        expect(result.remainingPools.health).toBeCloseTo(health - expectedDamage, 9);
    });

    it("suppresses Magnetic's break proc when the target is Electricity-immune", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { magnetic: 40 },
            health: 1_000,
            shields: 100,
            overguard: 0,
            maxShields: 100,
            armor: 0,
            faction: "",
            attackIntervalSeconds: 1,
            maxAttacks: 2,
            statusProcWeightsByType: { magnetic: 1 },
            statusRollsPerAttack: 1,
            statusImmuneTypes: ["electricity"],
        });

        expect(result.directDamageByPool.shields).toBe(100);
        expect(result.statusDamageByPool.health).toBe(0);
        expect(result.statusApplicationsByType.electricity).toBeUndefined();
    });

    it("resolves Nightwatch Napalm's six immediate/one-second direct Heat ticks and fixed proc chance", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 900,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            shotsPerMagazine: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 10,
            nightwatchNapalm: {
                directDamagePerProjectilePerTick: 150,
                heatProcChancePerTick: 0.68,
                heatStatusDurationSeconds: 3,
                heatDotDamagePerProcPerTick: 0,
                heatDotAccumulatorDamagePerTick: 0,
            },
        });

        expect(result.timeToKillSeconds).toBe(5);
        expect(result.directDamageByPool.health).toBe(900);
        expect(result.statusApplicationsByType.heat).toBeCloseTo(6 * 0.68, 8);
    });

    it("uses Nightwatch Napalm's three-second Heat proc duration for the final grouped ticks", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: {},
            health: 5_000,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            shotsPerMagazine: 1,
            attackCountLimit: 1,
            maxAttacks: 1,
            maxDurationSeconds: 12,
            nightwatchNapalm: {
                directDamagePerProjectilePerTick: 0,
                heatProcChancePerTick: 0.68,
                heatStatusDurationSeconds: 3,
                heatDotDamagePerProcPerTick: 10,
                heatDotAccumulatorDamagePerTick: 0,
            },
        });

        expect(result.statusApplicationsByType.heat).toBeCloseTo(6 * 0.68, 8);
        expect(result.statusDamageByPool.health).toBeCloseTo(258.4, 5);
        expect(result.timeToKillSeconds).toBeNull();
    });
});

describe("mixed-defense finite probability oracle", () => {
    it("preserves relative status routing when the encounter start is shifted", () => {
        for (const interval of [0.1, 0.2, 0.3, 0.07, 0.11, 0.13, 0.25, 0.4]) {
            for (const overguard of [53, 93, 151, 215, 273, 355]) {
                const run = (delay: number) => simulateExpectedWeaponEncounter({
                    damageByType: { impact: 1 }, health: 100_000, shields: 0, overguard,
                    armor: 300, faction: "", initialAttackDelaySeconds: delay,
                    attackIntervalSeconds: interval, maxAttacks: 15, stopAtSeconds: 2.41 + delay,
                    forcedStatusApplicationsPerAttackByType: { slash: 1, electricity: 1 },
                    dotDamagePerAttackByType: { slash: 60, electricity: 120 },
                    dotDamagePerApplicationByType: { slash: 60, electricity: 120 },
                });
                const baseline = run(0);
                for (const delay of [0.1, 0.3, 1.1]) {
                    const shifted = run(delay);
                    expect(shifted.attacks).toBe(baseline.attacks);
                    for (const pool of ["health", "shields", "overguard"] as const) {
                        expect(shifted.directDamageByPool[pool]).toBeCloseTo(baseline.directDamageByPool[pool], 8);
                        expect(shifted.statusDamageByPool[pool]).toBeCloseTo(baseline.statusDamageByPool[pool], 8);
                    }
                }
            }
        }
    });

    it.each([0, 0.1, 0.2, 0.3])("groups simultaneous status pulses after a %ss start delay", (delay) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 }, health: 100_000, shields: 0, overguard: 273,
            armor: 300, faction: "", initialAttackDelaySeconds: delay, attackIntervalSeconds: 0.1,
            maxAttacks: 15, stopAtSeconds: 2.41 + delay,
            forcedStatusApplicationsPerAttackByType: { slash: 1, electricity: 1 },
            dotDamagePerAttackByType: { slash: 60, electricity: 120 },
            dotDamagePerApplicationByType: { slash: 60, electricity: 120 },
        });
        // Independently enumerate integer tenths. Each hit seeds six ticks
        // of each type. Simultaneous Electricity ticks form one pulse.
        let overguard = 273;
        let directHealth = 0;
        let statusHealth = 0;
        let statusOverguard = 0;
        for (let time = 0; time <= 24; time++) {
            if (time < 15) {
                if (overguard > 0) overguard--;
                else directHealth++;
            }
            let slash = 0;
            let electricity = 0;
            for (let shot = 0; shot < 15; shot++) {
                const age = time - shot;
                if (age >= 10 && age <= 60 && age % 10 === 0) slash += 10;
                if (age >= 0 && age < 60 && age % 10 === 0) electricity += 20;
            }
            for (const [amount, armorMultiplier] of [[slash, 1], [electricity, 0.7]]) {
                if (amount <= 0) continue;
                if (overguard > 0) {
                    const applied = Math.min(overguard, amount);
                    overguard -= applied;
                    statusOverguard += applied;
                } else statusHealth += amount * armorMultiplier;
            }
        }
        expect(result.directDamageByPool.health).toBeCloseTo(directHealth, 9);
        expect(result.statusDamageByPool.overguard).toBeCloseTo(statusOverguard, 9);
        expect(result.statusDamageByPool.health).toBeCloseTo(statusHealth, 9);
    });

    it("reports when unsupported direct outcomes require mean pool history", () => {
        const input = {
            damageByType: { impact: 10 }, health: 1_000, shields: 100, overguard: 0,
            armor: 0, faction: "", attackIntervalSeconds: 1, maxAttacks: 1,
            expectedProjectiles: 1, critChance: 0.5, critMultiplier: 3,
        };
        expect(simulateExpectedWeaponEncounter(input).poolHistoryFallbackUsed).toBe(false);
        expect(simulateExpectedWeaponEncounter({ ...input, expectedDamageMultiplier: 2 }).poolHistoryFallbackUsed).toBe(true);
    });

    it.each([
        { overguard: 0, toxin: 0, interval: 0.05, mode: "body" },
        { overguard: 50, toxin: 0, interval: 0.05, mode: "body" },
        { overguard: 50, toxin: 30, interval: 0.05, mode: "body" },
        { overguard: 50, toxin: 30, interval: 0.05, mode: "weakspot" },
        { overguard: 50, toxin: 30, interval: 0.05, mode: "blockedArea" },
        { overguard: 0, toxin: 30, interval: 0.1, mode: "body" },
    ] as const)("matches independent hit and Viral histories for $mode, $overguard, $toxin", (profile) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100, toxin: profile.toxin },
            health: 250, shields: 150, overguard: profile.overguard, armor: 0, faction: "",
            critChance: 0.5, critMultiplier: 3, attackIntervalSeconds: profile.interval,
            enemyShieldGateHitMode: profile.mode, maxAttacks: 40, maxDurationSeconds: 10,
            statusProcWeightsByType: { viral: 1 }, statusRollsPerAttack: 0.5,
        });
        type State = { probability: number; health: number; shields: number; overguard: number; gateEnd: number; viral: number };
        let states: State[] = [{ probability: 1, health: 250, shields: 150, overguard: profile.overguard, gateEnd: -1, viral: 0 }];
        let expectedKillTime = 0;
        const damage = { health: 0, shields: 0, overguard: 0 };
        for (let index = 0; index < 40 && states.length; index++) {
            const time = index * profile.interval;
            const next = new Map<string, State>();
            for (const state of states) for (const critical of [1, 3]) {
                const probability = state.probability / 2;
                let { health, shields, overguard, gateEnd } = state;
                const { viral } = state;
                if (overguard > 0) {
                    const applied = Math.min(overguard, (100 + profile.toxin) * critical);
                    overguard -= applied;
                    damage.overguard += probability * applied;
                } else {
                    if (shields > 0) {
                        const applied = Math.min(shields, 100 * critical);
                        shields -= applied;
                        damage.shields += probability * applied;
                        if (shields === 0) gateEnd = time + 0.1;
                    }
                    const gate = state.shields > 0 || gateEnd - time <= 1e-10 || profile.mode === "weakspot"
                        ? 1 : profile.mode === "blockedArea" ? 0 : 0.05;
                    const viralMultiplier = viral > 0 ? 2 + 0.25 * (viral - 1) : 1;
                    const applied = Math.min(health,
                        (profile.toxin + (state.shields > 0 ? 0 : 100)) * critical * viralMultiplier * gate);
                    health -= applied;
                    damage.health += probability * applied;
                }
                if (health <= 1e-10) { expectedKillTime += probability * time; continue; }
                for (const addedViral of [0, 1]) {
                    const branch = { probability: probability / 2, health, shields, overguard, gateEnd,
                        viral: Math.min(10, viral + addedViral) };
                    const key = [health, shields, overguard, gateEnd.toFixed(10), branch.viral].join("|");
                    const existing = next.get(key);
                    if (existing) existing.probability += branch.probability;
                    else next.set(key, branch);
                }
            }
            states = [...next.values()];
        }
        expect(states).toHaveLength(0);
        expect(result.timeToKillSeconds).toBeCloseTo(expectedKillTime, 10);
        for (const pool of ["health", "shields", "overguard"] as const) {
            expect(result.directDamageByPool[pool]).toBeCloseTo(damage[pool], 9);
        }
    });
});

describe("fractional magazine cadence", () => {
    it.each([
        { magazine: 5, burst: 3, attacks: 16 },
        { magazine: 7.5, burst: 3, attacks: 24 },
        { magazine: 2.5, burst: 4, attacks: 13 },
    ])("times partial bursts in $magazine-attack magazines", ({ magazine, burst, attacks }) => {
        const cycleRate = 2;
        const intraBurstDelay = 0.07;
        const reload = 1.3;
        let expectedTime = 0.2;
        let fired = 0;
        for (let mag = 0; fired < attacks; mag++) {
            const size = Math.floor((mag + 1) * magazine) - Math.floor(mag * magazine);
            for (let shot = 0; shot < size && fired < attacks; shot++) {
                fired++;
                if (fired === attacks) break;
                expectedTime += shot === size - 1 ? 1 / cycleRate + reload
                    : (shot + 1) % burst === 0 ? 1 / cycleRate : intraBurstDelay;
            }
        }
        const input = {
            damageByType: { impact: 1 }, health: attacks, shields: 0, overguard: 0, armor: 0, faction: "",
            attackIntervalSeconds: 1, initialAttackDelaySeconds: 0.2, shotsPerMagazine: magazine,
            reloadDurationSeconds: reload, burstCount: burst, burstCycleRate: cycleRate,
            burstDelaySeconds: intraBurstDelay,
        };
        expect(simulateDirectAttackSequence(input).timeToKillSeconds).toBeCloseTo(expectedTime, 10);
        expect(simulateExpectedWeaponEncounter({ ...input, maxAttacks: attacks + 1 }).timeToKillSeconds)
            .toBeCloseTo(expectedTime, 10);
    });

    it("keeps reloads and first/last-shot bonuses aligned across 7- and 8-attack magazines", () => {
        const input = {
            damageByType: { impact: 100 },
            health: 1_750,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            expectedHitDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            shotsPerMagazine: 7.5,
            reloadDurationSeconds: 2,
            firstShotMagazineDamageBonus: 1,
            lastShotMagazineDamageBonus: 0.5,
        };

        const sequence = simulateDirectAttackSequence(input);
        const encounter = simulateExpectedWeaponEncounter({
            ...input,
            maxAttacks: 15,
            maxDurationSeconds: 20,
        });

        expect(sequence.attacksToKill).toBe(15);
        expect(sequence.timeToKillSeconds).toBe(16);
        expect(sequence.damageByPool.health).toBe(1_750);
        expect(encounter.attacks).toBe(15);
        expect(encounter.timeToKillSeconds).toBe(16);
        expect(encounter.directDamageByPool.health).toBe(1_750);
    });

    it("sums the correct burst-trigger count across fractional magazines", () => {
        const sequence = simulateDirectAttackSequence({
            damageByType: { impact: 1 },
            health: 15,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            expectedHitDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            shotsPerMagazine: 7.5,
            reloadDurationSeconds: 2,
            burstCount: 7,
            burstDelaySeconds: 0.1,
            burstCycleRate: 1,
        });

        expect(sequence.attacksToKill).toBe(15);
        expect(sequence.timeToKillSeconds).toBeCloseTo(5.2, 10);
    });

    it("sums Auto-Spool intervals over the actual prior magazine lengths", () => {
        const sequence = simulateDirectAttackSequence({
            damageByType: { impact: 1 },
            health: 15,
            shields: 0,
            overguard: 0,
            armor: 0,
            faction: "",
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            expectedHitDamageMultiplier: 1,
            attackIntervalSeconds: 1,
            shotsPerMagazine: 7.5,
            reloadDurationSeconds: 2,
            autoSpoolCadenceRule: testAutoSpoolCadence,
        });

        expect(sequence.attacksToKill).toBe(15);
        expect(sequence.timeToKillSeconds).toBeCloseTo(50 / 3, 10);
    });
});
