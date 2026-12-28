import { describe, expect, it, vi, beforeEach } from "vitest";
import type { ModEntry } from "../../../domain/catalog/modCatalog";
import { emptyEffect, getStancesForWeapon } from "../../../domain/catalog/modCatalog";
import { getWeaponCatalog, type WeaponEntry } from "../../../domain/catalog/weaponCatalog";
import { effectiveDrain } from "../../../domain/logic/capacityCalc";
import { resolveSavedStanceSlot } from "../modBuilderHelpers";

const mockExplainImpl = vi.fn();
const mockKillRateImpl = vi.fn();

vi.mock("../../../domain/logic/buildOptimizer", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return {
        ...actual,
        explainBuildAsync: (...args: unknown[]) => mockExplainImpl(...args),
        scoreOptimizerResultForConfiguration: () => 1250,
    };
});

vi.mock("../modBuilderMath", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return {
        ...actual,
        estimateGalvanizedPerStatusKillRateAsync: (...args: unknown[]) => mockKillRateImpl(...args),
        buildMathBreakdown: () => ({ mockedBreakdown: true }),
    };
});

import {
    cancelSharedOptimizerPool,
    computePostApplyOptimizerSignature,
    resolveImportedWeaponUpgradeState,
    runBuildOptimization,
    type RunBuildOptimizationParams,
} from "../modBuilderOptimizeAction";

function makeTestMod(uniqueName: string, name: string): ModEntry {
    const eff = { ...emptyEffect(), damageBonus: 1.65 };
    return {
        uniqueName,
        path: uniqueName,
        name,
        compatBucket: "Rifle",
        rawCompatName: "Rifle",
        polarity: "madurai",
        rarity: "Uncommon",
        drain: 9,
        baseDrain: 4,
        fusionLimit: 5,
        statsLabel: "+165% Damage",
        statsTextByRank: Array.from({ length: 6 }, () => "+165% Damage"),
        isExilus: false,
        isAura: false,
        isStance: false,
        hasDamageEffect: true,
        incompatibilityGroup: name,
        compatibilityTags: [],
        incompatibilityTags: [],
        effect: eff,
        effectsByRank: Array.from({ length: 6 }, () => eff),
    };
}

function makeTestWeapon(): WeaponEntry {
    return {
        uniqueName: "/Lotus/Weapons/Tenno/Rifle/TestRifle",
        name: "Test Rifle",
        category: "Primary",
        productCategory: "LongGuns",
        slot: "primary",
        type: "Rifle",
        trigger: "Auto",
        canOverLevel: false,
        isProgenitorWeapon: false,
        masteryReq: 0,
        polarities: ["madurai"],
        fireRate: 10,
        magazineSize: 60,
        reloadTime: 2.0,
        multishot: 1,
        critChance: 0.2,
        critMultiplier: 2.0,
        statusChance: 0.2,
        disposition: 1,
        omegaAttenuation: 1,
        noise: "Alarming",
        accuracy: 28,
        baseDamage: { impact: 10, puncture: 10, slash: 10 },
        totalBaseDamage: 30,
        attacks: [
            {
                name: "Normal Attack",
                speed: 10,
                crit_chance: 20,
                crit_mult: 2,
                status_chance: 20,
                shot_type: "Hit-Scan",
                damage: { impact: 10, puncture: 10, slash: 10 },
            },
        ],
    } as unknown as WeaponEntry;
}

function makeOptimizationParams(overrides: Partial<RunBuildOptimizationParams> = {}) {
    const weapon = makeTestWeapon();
    const serration = makeTestMod("/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod", "Serration");
    const buildCfg = {
        weaponRank: 30,
        masteryRank: 0,
        hasCatalyst: true,
        valenceBonusPct: 0.25,
        valenceElement: "heat" as const,
        optimizeValenceElement: false,
        incarnonUnlockedTier: 0 as const,
        incarnonSelectedOptionsByTier: {},
        optimizeIncarnonSelections: false,
    };
    const baseSignature = JSON.stringify({
        weapon: weapon.uniqueName,
        attack: 0,
        goal: "burst",
        buildCfg,
        slots: Array(8).fill(null),
        ranks: Array(8).fill(0),
        slotPols: ["madurai", "", "", "", "", "", "", ""],
        stance: [undefined, 0, ""],
        exilus: [false, undefined, 0, ""],
        arcane: [undefined, 0, true],
    });

    const appliedSlots = [serration, null, null, null, null, null, null, null];
    const appliedRanks = [5, 0, 0, 0, 0, 0, 0, 0];
    const appliedPols = ["madurai", "", "", "", "", "", "", ""];

    const optimizerApplyingRef = { current: false };
    const optimizerCancelledRef = { current: false };
    const optimizerInputSignatureRef = { current: baseSignature };
    const optimizerPoolRef = { current: null };
    const optimizerResultCacheRef = {
        current: {
            run: vi.fn(async () => ({
                mods: [serration],
                ranks: [5],
                slots: appliedSlots,
                slotRanks: appliedRanks,
                slotPolarities: appliedPols,
                exilusMod: null,
                exilusRank: 0,
                exilusPolarity: "",
                arcane: null,
                arcaneRank: 0,
                needsCatalyst: false,
                capacityValid: true,
                score: 1250,
            })),
        },
    };

    const setReasoning = vi.fn();
    const setReasoningMath = vi.fn();
    const setSlots = vi.fn();

    const params: RunBuildOptimizationParams = {
        weapon,
        selectedAttackIdx: 0,
        goal: "burst",
        battacorAltFireChargeCount: 3,
        vileDischargeGoalAvailable: false,
        selectedAttackOutOfRange: false,
        onlyOwned: false,
        ownedSet: new Set(),
        ownedModMaxRankByUniqueName: {},
        ownedModRankCountsByUniqueName: {},
        ownedArcaneUniqueNames: new Set(),
        ownedArcaneMaxRankByUniqueName: {},
        meleeDpsGoalAvailable: false,
        meleeDpsInputs: null,
        useCustomTargetStats: false,
        customTargetStats: { armor: 0, health: 1000, shields: 0, overguard: 0 },
        optimizerInputSignature: baseSignature,
        optimizerResultCacheRef: optimizerResultCacheRef as unknown as RunBuildOptimizationParams["optimizerResultCacheRef"],
        optimizerPoolRef,
        optimizerCancelledRef,
        optimizerApplyingRef,
        optimizerInputSignatureRef,
        optimizeMode: "optimize",
        optArcane: false,
        optExilus: false,
        slots: Array(8).fill(null),
        ranks: Array(8).fill(0),
        slotPols: [...appliedPols],
        hasExilus: false,
        exilusMod: null,
        exilusRank: 0,
        exilusPol: "",
        includeArcaneStats: true,
        arcane1: null,
        arcane1Rank: 0,
        warframeArmor: undefined,
        warframeMaxEnergy: undefined,
        warframeEnergyPercent: undefined,
        arcaneEnergyContext: {},
        allowForma: false,
        maxFormaAllowed: 0,
        formaCount: 0,
        stanceMod: null,
        stanceRank: 0,
        stancePol: "",
        stanceMods: [],
        compatMods: [serration],
        excluded: new Set(),
        allowNonMax: false,
        allowCatalyst: false,
        factionOn: false,
        faction: "",
        targetProfileOverride: undefined,
        conditionalState: {} as RunBuildOptimizationParams["conditionalState"],
        capacityCfg: { weaponRank: 30, masteryRank: 0, hasCatalyst: true, canOverLevel: false },
        buildCfg,
        incarnonRecord: null,
        currentReasoningContextKey: "ctx-1",
        externalStatusTypeCount: 0,
        externalStatusTypes: [],
        targetStatusImmunities: [],
        setOptimizerNotice: vi.fn(),
        setOptimizerProgress: vi.fn(),
        setOptimizing: vi.fn(),
        setStanceMod: vi.fn(),
        setStanceRank: vi.fn(),
        setStancePol: vi.fn(),
        setBuildCfg: vi.fn(),
        setHasExilus: vi.fn(),
        setExilusMod: vi.fn(),
        setExilusRank: vi.fn(),
        setExilusPol: vi.fn(),
        setSlots,
        setRanks: vi.fn(),
        setSlotPols: vi.fn(),
        setArcane1: vi.fn(),
        setArcane1Rank: vi.fn(),
        setReasoning,
        setReasoningContextAtOptimization: vi.fn(),
        setReasoningMath,
        ...overrides,
    };

    return {
        params,
        serration,
        optimizerApplyingRef,
        optimizerCancelledRef,
        optimizerInputSignatureRef,
        setSlots,
        setReasoning,
        setReasoningMath,
    };
}

describe("ModBuilder Milestone 5 review fixes", () => {
    beforeEach(() => {
        mockExplainImpl.mockReset();
        mockKillRateImpl.mockReset();
    });

    it.each(["obsolete", "missing"])("preserves +10 on Iron Staff Prime with %s saved stance data", (savedStance) => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Iron Staff Prime")!;
        const stances = getStancesForWeapon(weapon);
        const { stanceMod, stanceRank, stancePol } = resolveSavedStanceSlot(weapon, stances, {
            stanceModUniqueName: savedStance === "obsolete" ? stances[0]?.uniqueName : undefined,
            stanceRank: 3,
            stancePol: "madurai",
        });

        expect(stanceMod?.name).toBe("Primal Fury");
        expect(stancePol).toBe("zenurik");
        expect(effectiveDrain(stanceMod!, stancePol, stanceRank)).toBe(-10);
    });

    it("preserves the saved rank and polarity of Garuda Talons' editable stance", () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Garuda Talons")!;
        const stances = getStancesForWeapon(weapon);
        const stance = stances.find((mod) => mod.name === "Four Riders")!;
        const resolved = resolveSavedStanceSlot(weapon, stances, {
            stanceModUniqueName: stance.uniqueName,
            stanceRank: 1,
            stancePol: "omni",
        });

        expect(resolved).toEqual({ stanceMod: stance, stanceRank: 1, stancePol: "omni" });
    });

    it("applies polarizedCount rank-40 over-level progression and hasCatalyst feature flags", () => {
        // Rank-40 weapon (Kuva/Tenet/Coda/Paracesis) with 3 Forma -> rank 36 + Catalyst object
        expect(
            resolveImportedWeaponUpgradeState({
                canOverLevel: true,
                currentWeaponRank: 30,
                currentHasCatalyst: false,
                currentHasExilus: false,
                polarizedCount: 3,
                features: { hasCatalyst: true },
            }),
        ).toEqual({
            weaponRank: 36,
            hasCatalyst: true,
            hasExilus: false,
        });

        // Rank-40 weapon with 7 Forma -> capped at rank 40 + numeric bitmask (Catalyst=1 | Exilus=2)
        expect(
            resolveImportedWeaponUpgradeState({
                canOverLevel: true,
                currentWeaponRank: 30,
                currentHasCatalyst: false,
                currentHasExilus: false,
                polarizedCount: 7,
                features: 3,
            }),
        ).toEqual({
            weaponRank: 40,
            hasCatalyst: true,
            hasExilus: true,
        });

        // Standard rank-30 weapon ignores polarizedCount for weaponRank while honoring Catalyst
        expect(
            resolveImportedWeaponUpgradeState({
                canOverLevel: false,
                currentWeaponRank: 30,
                currentHasCatalyst: false,
                currentHasExilus: false,
                polarizedCount: 5,
                features: 1,
            }),
        ).toEqual({
            weaponRank: 30,
            hasCatalyst: true,
            hasExilus: false,
        });
    });

    it("releases optimizerApplyingRef before async explanation and aborts reasoning on Cancel", async () => {
        const {
            params,
            serration,
            optimizerApplyingRef,
            optimizerCancelledRef,
            optimizerInputSignatureRef,
            setSlots,
            setReasoning,
            setReasoningMath,
        } = makeOptimizationParams();

        let resolveExplain!: (value: unknown) => void;
        let applyingDuringExplain: boolean | null = null;
        let sigDuringExplain = "";

        mockExplainImpl.mockImplementation(
            () =>
                new Promise((resolve) => {
                    applyingDuringExplain = optimizerApplyingRef.current;
                    sigDuringExplain = optimizerInputSignatureRef.current;
                    resolveExplain = resolve;
                }),
        );
        mockKillRateImpl.mockResolvedValue(undefined);

        const runPromise = runBuildOptimization(params);
        await vi.waitFor(() => {
            expect(applyingDuringExplain).not.toBeNull();
        });

        expect(setSlots).toHaveBeenCalledTimes(1);
        expect(applyingDuringExplain).toBe(false);
        expect(JSON.parse(sigDuringExplain).slots[0]).toBe(serration.uniqueName);

        // User clicks "Cancel Optimization" while explainBuildAsync is in flight
        optimizerCancelledRef.current = true;
        cancelSharedOptimizerPool();
        resolveExplain({ summary: "stale" });
        await runPromise;

        expect(setReasoning).not.toHaveBeenCalled();
        expect(setReasoningMath).not.toHaveBeenCalled();
    });

    it("aborts setReasoning and setReasoningMath when user edits any slot/target during async explanation", async () => {
        const {
            params,
            optimizerApplyingRef,
            optimizerInputSignatureRef,
            setReasoning,
            setReasoningMath,
        } = makeOptimizationParams();

        let resolveKillRate!: (value: unknown) => void;
        mockExplainImpl.mockResolvedValue({ summary: "initial-reasoning" });
        mockKillRateImpl.mockImplementation(
            () =>
                new Promise((resolve) => {
                    expect(optimizerApplyingRef.current).toBe(false);
                    resolveKillRate = resolve;
                }),
        );

        const runPromise = runBuildOptimization(params);
        await vi.waitFor(() => {
            expect(mockKillRateImpl).toHaveBeenCalledTimes(1);
        });
        expect(setReasoning).toHaveBeenCalledTimes(1);

        // User edits a slot or target while kill-rate breakdown is computing
        optimizerInputSignatureRef.current = computePostApplyOptimizerSignature(
            optimizerInputSignatureRef.current,
            {
                buildCfg: params.buildCfg,
                slots: Array(8).fill(null),
                ranks: Array(8).fill(0),
                slotPols: params.slotPols,
                stanceMod: null,
                stanceRank: 0,
                stancePol: "",
                hasExilus: false,
                exilusMod: null,
                exilusRank: 0,
                exilusPol: "",
                arcane1: null,
                arcane1Rank: 0,
                includeArcaneStats: true,
            },
        );
        resolveKillRate(1.5);
        await runPromise;

        expect(setReasoningMath).not.toHaveBeenCalled();
    });

    it("auto-selects the highest-grant owned stance on an unpolarized slot and retains built-in Exalted stances in Owned Only mode", async () => {
        const makeStance = (uniqueName: string, name: string, polarity: string, isBuiltIn = false): ModEntry => ({
            ...makeTestMod(uniqueName, name),
            compatBucket: "Stance",
            rawCompatName: "Tonfas",
            path: uniqueName,
            polarity,
            baseDrain: -2,
            fusionLimit: 3,
            isStance: true,
            isBuiltIn,
            effect: emptyEffect(),
            effectsByRank: Array.from({ length: 4 }, () => emptyEffect()),
        } as unknown as ModEntry);

        // 1. Unpolarized stance slot (Dabormu): should select the owned R3 stance (-5) over R0 (-2), not null.
        const gemini = makeStance("/Lotus/Weapons/Tenno/Melee/MeleeTrees/TonfaCmbOneMeleeTree", "Gemini Cross", "madurai");
        const sovereign = makeStance("/Lotus/Weapons/Tenno/Melee/MeleeTrees/TonfaCmbTwoMeleeTree", "Sovereign Outcast", "naramon");
        const dabormu = {
            ...makeTestWeapon(),
            uniqueName: "/Lotus/Weapons/Sentients/SentEntTonfa/SentEntTonfaWeapon",
            name: "Dabormu",
            category: "Melee" as const,
            weaponType: "Tonfa",
            modCompat: "Melee" as const,
            tags: [],
        } as unknown as WeaponEntry;
        const setStanceMod = vi.fn();
        const setStanceRank = vi.fn();
        const unpol = makeOptimizationParams({
            weapon: dabormu,
            onlyOwned: true,
            ownedSet: new Set([gemini.uniqueName, sovereign.uniqueName]),
            ownedModMaxRankByUniqueName: { [gemini.uniqueName]: 0, [sovereign.uniqueName]: 3 },
            ownedModRankCountsByUniqueName: { [gemini.uniqueName]: { "0": 1 }, [sovereign.uniqueName]: { "3": 1 } },
            stancePol: "",
            stanceMods: [gemini, sovereign],
            setStanceMod,
            setStanceRank,
        });
        mockExplainImpl.mockResolvedValue({ summary: "ok" });
        mockKillRateImpl.mockResolvedValue(undefined);
        await runBuildOptimization(unpol.params);
        expect(setStanceMod).toHaveBeenCalledWith(sovereign);
        expect(setStanceRank).toHaveBeenCalledWith(3);

        // 2. Built-in Exalted stance under Owned Only: must be preserved even though it is not in ownedSet.
        const primalFury = makeStance("/Lotus/Weapons/Tenno/Melee/MeleeTrees/MonkeyKingStaffMeleeTreeRework", "Primal Fury", "zenurik", true);
        const ironStaffPrime = {
            ...dabormu,
            uniqueName: "/Lotus/Powersuits/MonkeyKing/WukongPrimeStaff",
            name: "Iron Staff Prime",
            isExalted: true,
            stancePolarity: "zenurik",
        } as unknown as WeaponEntry;
        const setExaltedStanceMod = vi.fn();
        const setExaltedStanceRank = vi.fn();
        const pressurePoint = makeTestMod("/Lotus/Upgrades/Mods/Melee/WeaponMeleeDamageMod", "Pressure Point");
        const exalted = makeOptimizationParams({
            weapon: ironStaffPrime,
            onlyOwned: true,
            compatMods: [pressurePoint],
            ownedSet: new Set([pressurePoint.uniqueName]),
            ownedModMaxRankByUniqueName: { [pressurePoint.uniqueName]: 5 },
            ownedModRankCountsByUniqueName: { [pressurePoint.uniqueName]: { "5": 1 } },
            stanceMod: primalFury,
            stanceRank: 3,
            stancePol: "zenurik",
            stanceMods: [primalFury],
            setStanceMod: setExaltedStanceMod,
            setStanceRank: setExaltedStanceRank,
        });
        await runBuildOptimization(exalted.params);
        expect(setExaltedStanceMod).toHaveBeenCalledWith(primalFury);
        expect(setExaltedStanceRank).toHaveBeenCalledWith(3);
    });
});
