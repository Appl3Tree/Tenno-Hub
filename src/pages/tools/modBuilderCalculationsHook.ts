import { useEffect, useMemo, useState } from "react";
import type { ArcaneEntry } from "../../domain/catalog/arcaneCatalog";
import { getEnemyProfile } from "../../domain/catalog/enemyProfiles";
import { OVERPRESSURED_ROUNDS_MOD_PATH } from "../../domain/catalog/modEffectUtils";
import { emptyEffect, type ModEffect, type ModEntry } from "../../domain/catalog/modCatalog";
import {
    getMeleeComboRules,
    isBurstTriggerType,
    supportsStanceLikeMods,
    usesMeleeDamageModel,
    type WeaponEntry,
} from "../../domain/catalog/weaponCatalog";
import { getArcaneEffectAtRank } from "../../domain/logic/arcaneEffects";
import { getTargetProfileAssumptions, type OptimizeGoal, type TargetProfileOverride } from "../../domain/logic/buildOptimizer";
import { computeCapacity, type CapacityConfig } from "../../domain/logic/capacityCalc";
import {
    avgHitDamageMultiplier,
    calculateBuild,
    calculateBuildForExpectedEncounter,
    calculateMeleeAverageDps,
    estimatePelletHits,
    hasAccuracyAffectingPelletEffect,
    normalizeOverpressuredRoundsSpreadSnapshot,
    withoutBurstOnlyConditionalAssumptions,
    type ConditionalState,
    type MeleeAverageDpsParameters,
} from "../../domain/logic/damageCalc";
import type { StatusDamageType } from "../../domain/logic/damageRuleset";
import { getSteelPathEnemyLevel } from "../../domain/logic/enemyScaling";
import { getSentientIncisionDamageType } from "../../domain/logic/sentientIncision";
import { calculateStaticDischargeCycle, type StaticDischargeStartingOrder } from "../../domain/logic/staticDischargeCycle";
import { calculateDirectDamageToInitialPools, simulateDirectAttackSequence, type DirectTargetDamageInput, type ExpectedWeaponEncounterInput, type ExpectedWeaponEncounterResult } from "../../domain/logic/targetDamage";
import { calculateTennokaiAttackTimeline, findSupportedTennokaiAttackPair } from "../../domain/logic/tennokaiTimeline";
import type { ExternalStatusType } from "../../domain/logic/uniqueStatusRules";
import { calculateVileDischargeTimeline } from "../../domain/logic/vileDischargeTimeline";
import { fmt, type BuildExportPayload } from "./modBuilderExport";
import {
    applyWeaponConfig,
    getBuilderDisplayModName,
    getTargetHitLocationProfile,
    SLOT_COUNT,
} from "./modBuilderHelpers";
import {
    buildDamageTypeSourceDescriptions,
    estimateGalvanizedPerStatusKillRateAsync,
    simulateExpectedWeaponEncounterAsync,
} from "./modBuilderMath";

export interface UseModBuilderCalculationsParams {
    weapon: WeaponEntry | null;
    activeWeaponState: ReturnType<typeof applyWeaponConfig> | null;
    activeCalcWeapon: WeaponEntry | null;
    slots: (ModEntry | null)[];
    ranks: number[];
    slotPols: string[];
    stanceMod: ModEntry | null;
    stanceRank: number;
    stancePol: string;
    hasExilus: boolean;
    exilusMod: ModEntry | null;
    exilusRank: number;
    exilusPol: string;
    includeArcaneStats: boolean;
    arcane1: ArcaneEntry | null;
    arcane1Rank: number;
    warframeArmor: number | undefined;
    arcaneEnergyContext: { warframeMaxEnergy?: number; warframeEnergyPercent?: number };
    capacityCfg: CapacityConfig;
    goal: OptimizeGoal;
    conditionalMode: ConditionalState["mode"];
    externalConditionalStacks: number;
    conditionalState: ConditionalState;
    activeBattacorScoringConditionalState: ConditionalState;
    overpressuredRoundsSpreadMinimumDegrees: number | undefined;
    overpressuredRoundsSpreadMaximumDegrees: number | undefined;
    targetRadiusMeters: number | undefined;
    attackFalloffDistanceMeters: number | undefined;
    factionOn: boolean;
    faction: string;
    targetProfileOverride: TargetProfileOverride | undefined;
    externalStatusTypeCount: number;
    externalStatusTypes: ExternalStatusType[];
    targetStatusImmunities: StatusDamageType[];
    targetStartsWithHeat: boolean;
    staticDischargeStartingOrder: StaticDischargeStartingOrder;
    staticDischargeFirstAnimationSeconds: number;
    tennokaiRegularHitsBetweenHeavy: number;
    tennokaiBlockedHitsBetweenHeavy: number;
    meleeDpsInputs: MeleeAverageDpsParameters | null;
    currentBuildExport: BuildExportPayload | null;
    selectedEnemyProfileId: string;
    useCustomTargetStats: boolean;
    scaleCustomTargetByLevel: boolean;
    enemyCurrentLevel: number;
    isSteelPath: boolean;
    punctureVipStackCap: boolean;
    nearbyEnemyCount: number;
    nearbyGasOuterEnemyCount: number;
    nearbyBlastEnemyCount: number;
    nearbySwipeTargetCount: number;
    nearbyVulcanBlitzEnemyCount: number;
    nearbyVulcanBlitzAverageDistanceMeters: number;
    nearbyAcidShellsEnemyCount: number;
    nearbyAcidShellsAverageDistanceMeters: number;
    nearbyThermomagneticShellsEnemyCount: number;
    nearbyThermomagneticShellsAverageDistanceMeters: number;
    nearbyCombustionBeamEnemyCount: number;
    nearbyCombustionBeamAverageDistanceMeters: number;
}

export function useModBuilderCalculations(params: UseModBuilderCalculationsParams) {
    const {
        weapon,
        activeWeaponState,
        activeCalcWeapon,
        slots,
        ranks,
        slotPols,
        stanceMod,
        stanceRank,
        stancePol,
        hasExilus,
        exilusMod,
        exilusRank,
        exilusPol,
        includeArcaneStats,
        arcane1,
        arcane1Rank,
        warframeArmor,
        arcaneEnergyContext,
        capacityCfg,
        goal,
        conditionalMode,
        externalConditionalStacks,
        conditionalState,
        activeBattacorScoringConditionalState,
        overpressuredRoundsSpreadMinimumDegrees,
        overpressuredRoundsSpreadMaximumDegrees,
        targetRadiusMeters,
        attackFalloffDistanceMeters,
        factionOn,
        faction,
        targetProfileOverride,
        externalStatusTypeCount,
        externalStatusTypes,
        targetStatusImmunities,
        targetStartsWithHeat,
        staticDischargeStartingOrder,
        staticDischargeFirstAnimationSeconds,
        tennokaiRegularHitsBetweenHeavy,
        tennokaiBlockedHitsBetweenHeavy,
        meleeDpsInputs,
        currentBuildExport,
        selectedEnemyProfileId,
        useCustomTargetStats,
        scaleCustomTargetByLevel,
        enemyCurrentLevel,
        isSteelPath,
        punctureVipStackCap,
        nearbyEnemyCount,
        nearbyGasOuterEnemyCount,
        nearbyBlastEnemyCount,
        nearbySwipeTargetCount,
        nearbyVulcanBlitzEnemyCount,
        nearbyVulcanBlitzAverageDistanceMeters,
        nearbyAcidShellsEnemyCount,
        nearbyAcidShellsAverageDistanceMeters,
        nearbyThermomagneticShellsEnemyCount,
        nearbyThermomagneticShellsAverageDistanceMeters,
        nearbyCombustionBeamEnemyCount,
        nearbyCombustionBeamAverageDistanceMeters,
    } = params;

    const allSlotsForCap = useMemo(() => {
        const s = [...slots];
        if (weapon && supportsStanceLikeMods(weapon) && stanceMod) s.unshift(stanceMod);
        if (hasExilus) s.push(exilusMod);
        return s;
    }, [slots, stanceMod, exilusMod, hasExilus, weapon]);
    const allPolsForCap  = useMemo(() => {
        const p = [...slotPols];
        if (weapon && supportsStanceLikeMods(weapon) && stanceMod) p.unshift(stancePol);
        if (hasExilus) p.push(exilusPol);
        return p;
    }, [slotPols, stancePol, exilusPol, hasExilus, weapon, stanceMod]);
    const allRanksForCap = useMemo(() => {
        const r = [...ranks];
        if (weapon && supportsStanceLikeMods(weapon) && stanceMod) r.unshift(stanceRank);
        if (hasExilus) r.push(exilusRank);
        return r;
    }, [ranks, stanceMod, stanceRank, exilusRank, hasExilus, weapon]);
    const activeBuildEffects = useMemo(() => {
        const effects: (ModEffect | null)[] = [
            ...(activeWeaponState?.activeIncarnonEffects ?? []),
            ...allSlotsForCap.map((mod, i) => {
            if (!mod) return null;
            const r = allRanksForCap[i] ?? mod.fusionLimit;
            return mod.effectsByRank[r] ?? mod.effect;
            }),
        ];
        if (includeArcaneStats && arcane1) {
            const ae = getArcaneEffectAtRank(arcane1, arcane1Rank, warframeArmor, true, arcaneEnergyContext);
            if (ae) effects.push({
                ...emptyEffect(),
                ...ae,
                conditionalEffects: [...(ae.conditionalEffects ?? [])],
            });
        }
        return effects;
    }, [activeWeaponState, allSlotsForCap, allRanksForCap, includeArcaneStats, arcane1, arcane1Rank, warframeArmor, arcaneEnergyContext]);
    const activeEnergyChannelBonusDamagePerEnergy = Math.max(
        0,
        ...activeBuildEffects.map((effect) => effect?.energyChannelBonusDamagePerEnergy ?? 0),
    );
    const activeEnergyChannelMaximumBonusDamage = Math.max(
        0,
        ...activeBuildEffects.map((effect) => effect?.energyChannelMaximumBonusDamage ?? 0),
    );
    const activeAvengingTruthDamageAbsorptionFraction = Math.max(
        0,
        ...activeBuildEffects.map((effect) => effect?.avengingTruthDamageAbsorptionFraction ?? 0),
    );
    const activeFluxOverdriveMaximumOscillatingStatusChancePercent = Math.max(
        0,
        ...activeBuildEffects.map((effect) => (effect?.fluxOverdriveMaxOscillatingStatusChanceBonus ?? 0) * 100),
    );
    const activeAccuracyAffectingEffect = hasAccuracyAffectingPelletEffect(activeBuildEffects);
    const activeSentientBarrageSelected = activeBuildEffects.some((effect) =>
        (effect?.sentientBarrageCritChanceAndDamageBonus ?? 0) > 0,
    );
    const activeOverpressuredRoundsSelected = allSlotsForCap.some((mod) =>
        mod?.path === OVERPRESSURED_ROUNDS_MOD_PATH,
    );
    const activeOverpressuredRoundsSpreadSnapshot = useMemo(
        () => normalizeOverpressuredRoundsSpreadSnapshot(
            overpressuredRoundsSpreadMinimumDegrees,
            overpressuredRoundsSpreadMaximumDegrees,
        ),
        [overpressuredRoundsSpreadMinimumDegrees, overpressuredRoundsSpreadMaximumDegrees],
    );
    const activeOverpressuredBurstSnapshotApplies = Boolean(
        goal === "burst" &&
        activeOverpressuredRoundsSelected &&
        activeCalcWeapon?.name.toLowerCase() === "efv-5 jupiter" &&
        activeCalcWeapon.selectedAttackName?.toLowerCase() === "buckshot" &&
        activeOverpressuredRoundsSpreadSnapshot,
    );
    const activeUnsupportedSpreadModifier = allSlotsForCap.some((mod, index) => {
        if (!mod || mod.path === OVERPRESSURED_ROUNDS_MOD_PATH) return false;
        const rank = allRanksForCap[index] ?? mod.fusionLimit;
        return (mod.unparsedStatsByRank?.[rank] ?? []).some((line) => /spread|accuracy/i.test(line));
    });
    const activePelletHitEstimateEnabled = Boolean(
        activeCalcWeapon?.selectedAttackPelletSpreadCone &&
        estimatePelletHits(
            activeCalcWeapon.selectedAttackPelletSpreadCone,
            activeCalcWeapon.multishot,
            targetRadiusMeters,
            attackFalloffDistanceMeters,
        ) &&
        !activeAccuracyAffectingEffect &&
        !activeUnsupportedSpreadModifier &&
        (!activeOverpressuredRoundsSelected || activeOverpressuredBurstSnapshotApplies),
    );
    const activeTargetAssumptions = useMemo(
        () => getTargetProfileAssumptions(factionOn ? faction : "", targetProfileOverride),
        [factionOn, faction, targetProfileOverride],
    );
    const activeBattacorAltFireSelected = activeCalcWeapon?.name === "Battacor" &&
        activeCalcWeapon.selectedAttackName === "Secondary Fire" && activeCalcWeapon.selectedAttackIsAreaDamage === false;
    const activeBurstOnlyAttackLimitation = activeCalcWeapon?.selectedAttackBurstOnlyModelLimitation;
    const activeBurstOnlyScoringBlocked = Boolean(activeBurstOnlyAttackLimitation && goal !== "burst");
    const activeSentientIncisionSelected = activeBuildEffects.some((effect) =>
        (effect?.sentientIncisionDamageBonus ?? 0) > 0,
    );
    const activeSentientIncisionUnsupportedTarget = Boolean(
        activeSentientIncisionSelected &&
        activeCalcWeapon?.selectedAttackUsesSlamDamageBonus !== true &&
        !getSentientIncisionDamageType(factionOn ? faction : "", activeTargetAssumptions.overguard > 0),
    );
    const activeSentientIncisionOverguardTimelineLimit = Boolean(
        activeSentientIncisionSelected && activeCalcWeapon?.selectedAttackUsesSlamDamageBonus !== true &&
        activeTargetAssumptions.overguard > 0,
    );
    const activeAttackModelLimitationBlocksScoring = Boolean(
        (activeCalcWeapon?.selectedAttackModelLimitation && !activePelletHitEstimateEnabled) ||
        activeBurstOnlyScoringBlocked,
    );
    const activeFiniteAttackModelLimitationBlocksScoring = Boolean(
        activeAttackModelLimitationBlocksScoring || activeOverpressuredBurstSnapshotApplies ||
        activeSentientIncisionUnsupportedTarget || activeSentientIncisionOverguardTimelineLimit || activeBattacorAltFireSelected ||
        activeBurstOnlyAttackLimitation,
    );
    const pelletEstimateConditionalState = useMemo(
        () => activePelletHitEstimateEnabled
            ? {
                ...activeBattacorScoringConditionalState,
                ...(activeOverpressuredBurstSnapshotApplies && activeOverpressuredRoundsSpreadSnapshot
                    ? {
                        overpressuredRoundsSpreadMinimumDegrees: activeOverpressuredRoundsSpreadSnapshot.minimumSpreadDegrees,
                        overpressuredRoundsSpreadMaximumDegrees: activeOverpressuredRoundsSpreadSnapshot.maximumSpreadDegrees,
                    }
                    : {}),
            }
            : {
                ...activeBattacorScoringConditionalState,
                targetRadiusMeters: undefined,
                overpressuredRoundsSpreadMinimumDegrees: undefined,
                overpressuredRoundsSpreadMaximumDegrees: undefined,
            },
        [activePelletHitEstimateEnabled, activeOverpressuredBurstSnapshotApplies, activeOverpressuredRoundsSpreadSnapshot, activeBattacorScoringConditionalState],
    );
    const finitePelletEstimateConditionalState = useMemo(
        () => withoutBurstOnlyConditionalAssumptions(pelletEstimateConditionalState) ?? pelletEstimateConditionalState,
        [pelletEstimateConditionalState],
    );
    const sentientSurgeRefillPerKill = activeBuildEffects.reduce(
        (total, effect) => total + (effect?.sentientSurgeMagazineRefillPerKill ?? 0),
        0,
    );
    const sentientSurgeActiveTendrils = conditionalMode === "initial"
        ? 0
        : conditionalMode === "fullyStacked"
            ? 4
            : conditionalMode === "custom"
                ? Math.max(0, Math.min(4, externalConditionalStacks))
                : 2.8;
    const hasActiveProtonJet = activeBuildEffects.some((effect) =>
        effect?.conditionalEffects.some((conditional) =>
            conditional.trigger === "whileWallLatched" && (conditional.stats.critChanceBonus ?? 0) > 0,
        ),
    );
    const hasActiveProtonSnap = activeBuildEffects.some((effect) =>
        effect?.conditionalEffects.some((conditional) =>
            conditional.trigger === "whileWallLatched" && (conditional.stats.toxinBonus ?? 0) > 0,
        ),
    );
    const activeProtonSnapConditional = activeBuildEffects
        .flatMap((effect) => effect?.conditionalEffects ?? [])
        .find((conditional) => conditional.trigger === "whileWallLatched" && (conditional.stats.toxinBonus ?? 0) > 0);
    const activeBuildEffectSourceLabels = useMemo(() => {
        const labels = [
            ...(activeWeaponState?.activeIncarnonEffects ?? []).map((_, index) => `selected Incarnon evolution ${index + 1}`),
            ...allSlotsForCap.map((mod, i) => {
                if (!mod) return `slot ${i + 1}`;
                if (i < SLOT_COUNT) return `${getBuilderDisplayModName(mod)} (slot ${i + 1})`;
                return `${getBuilderDisplayModName(mod)} (exilus)`;
            }),
        ];
        if (includeArcaneStats && arcane1) labels.push(`${arcane1.name} (arcane)`);
        return labels;
    }, [activeWeaponState, allSlotsForCap, includeArcaneStats, arcane1]);
    const killRateInputToken = useMemo(
        () =>
            activeCalcWeapon
                ? {
                      weapon: activeCalcWeapon,
                      effects: activeBuildEffects,
                      targetFaction: factionOn ? faction : "",
                      targetProfileOverride,
                      conditionalState: activeBattacorScoringConditionalState,
                      externalStatusTypeCount,
                      externalStatusTypes,
                      targetStatusImmunities,
                  }
                : null,
        [
            activeCalcWeapon,
            activeBuildEffects,
            factionOn,
            faction,
            targetProfileOverride,
            activeBattacorScoringConditionalState,
            externalStatusTypeCount,
            externalStatusTypes,
            targetStatusImmunities,
        ],
    );
    const [deferredKillRateEntry, setDeferredKillRateEntry] = useState<{
        token: NonNullable<typeof killRateInputToken>;
        value: number | undefined;
    } | null>(null);
    useEffect(() => {
        if (!killRateInputToken) return;
        let cancelled = false;
        const currentToken = killRateInputToken;
        void estimateGalvanizedPerStatusKillRateAsync(
            currentToken.weapon,
            currentToken.effects,
            currentToken.targetFaction,
            currentToken.targetProfileOverride,
            currentToken.conditionalState,
            currentToken.externalStatusTypeCount,
            currentToken.externalStatusTypes,
            currentToken.targetStatusImmunities,
            () => cancelled,
        ).then((value) => {
            if (!cancelled) {
                setDeferredKillRateEntry({ token: currentToken, value });
            }
        });
        return () => {
            cancelled = true;
        };
    }, [killRateInputToken]);
    const hasPendingGalvanizedKillRate = Boolean(
        killRateInputToken &&
            deferredKillRateEntry?.token !== killRateInputToken &&
            killRateInputToken.weapon.selectedAttackIsAreaDamage !== true &&
            killRateInputToken.conditionalState.mode === "realistic" &&
            killRateInputToken.effects.some((effect) =>
                effect?.conditionalEffects?.some(
                    (conditional) =>
                        conditional.trigger === "onKill" &&
                        (conditional.stats.directDamagePerStatusBonus ?? 0) > 0,
                ) === true,
            ),
    );
    const expectedKillRatePerSecond =
        killRateInputToken && deferredKillRateEntry?.token === killRateInputToken
            ? deferredKillRateEntry.value
            : undefined;
    const activeMetrics = useMemo(
        () => activeCalcWeapon ? calculateBuild(activeCalcWeapon, activeBuildEffects, factionOn ? faction : "", {
            conditionalState: pelletEstimateConditionalState,
            isEximusTarget: targetProfileOverride?.isEximusTarget,
            targetHasOverguard: activeTargetAssumptions.overguard > 0,
            statusImmuneTypes: activeTargetAssumptions.statusImmuneTypes,
            statusStackCaps: activeTargetAssumptions.statusStackCaps,
            hitLocation: getTargetHitLocationProfile(factionOn ? faction : "", targetProfileOverride),
            ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
        }) : null,
        [activeCalcWeapon, activeBuildEffects, factionOn, faction, pelletEstimateConditionalState, activeTargetAssumptions, expectedKillRatePerSecond, targetProfileOverride],
    );
    const activeStaticDischargeSelected = activeBuildEffects.some((effect) =>
        (effect?.staticDischargeDamagePerWeaponDamage ?? 0) > 0,
    );
    const staticDischargeCycle = useMemo(() => {
        if (!weapon || !activeStaticDischargeSelected) return null;
        return calculateStaticDischargeCycle({
            weapon,
            mods: activeBuildEffects,
            startingOrder: staticDischargeStartingOrder,
            firstAnimationSeconds: staticDischargeFirstAnimationSeconds,
            targetFaction: factionOn ? faction : "",
            damageOptions: {
                conditionalState,
                isEximusTarget: targetProfileOverride?.isEximusTarget,
                targetHasOverguard: activeTargetAssumptions.overguard > 0,
                statusImmuneTypes: activeTargetAssumptions.statusImmuneTypes,
                statusStackCaps: activeTargetAssumptions.statusStackCaps,
                hitLocation: getTargetHitLocationProfile(factionOn ? faction : "", targetProfileOverride),
                ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
            },
        });
    }, [weapon, activeStaticDischargeSelected, activeBuildEffects, staticDischargeStartingOrder, staticDischargeFirstAnimationSeconds, factionOn, faction, conditionalState, targetProfileOverride, activeTargetAssumptions, expectedKillRatePerSecond]);
    const activeBuildHasTennokai = activeBuildEffects.some((effect) => effect?.tennokaiEnabled === true);
    const tennokaiAttackPair = activeCalcWeapon ? findSupportedTennokaiAttackPair(activeCalcWeapon) : null;
    const tennokaiGoalAvailable = tennokaiAttackPair !== null;
    const vileDischargeGoalAvailable = Boolean(
        activeCalcWeapon?.name === "Embolist" && activeCalcWeapon.selectedAttackName === "Normal Attack",
    );
    const activeVileDischargeSelected = activeBuildEffects.some((effect) =>
        (effect?.vileDischargeMaximumDamage ?? 0) > 0,
    );
    const vileDischargeTimeline = useMemo(() => {
        if (!activeCalcWeapon || !activeVileDischargeSelected) return null;
        return calculateVileDischargeTimeline({
            weapon: activeCalcWeapon,
            mods: activeBuildEffects,
            targetFaction: factionOn ? faction : "",
            targetProfile: {
                health: activeTargetAssumptions.health,
                shields: activeTargetAssumptions.shields,
                overguard: activeTargetAssumptions.overguard,
                armor: activeTargetAssumptions.armor,
                baseArmorValue: targetProfileOverride?.armorBaseValue ?? activeTargetAssumptions.armor,
                armorLevelMultiplier: targetProfileOverride?.armorLevelMultiplier ?? 1,
                toxinBypassesShields: activeTargetAssumptions.toxinBypassesShields,
                nearbyExplosionEnemyCountWithin3m: targetProfileOverride?.nearbyEnemyCount ?? 0,
                nearbyExplosionEnemyCountFrom3To6m: targetProfileOverride?.nearbyGasOuterEnemyCount ?? 0,
            },
            damageOptions: {
                conditionalState,
                isEximusTarget: targetProfileOverride?.isEximusTarget,
                targetHasOverguard: activeTargetAssumptions.overguard > 0,
                statusImmuneTypes: activeTargetAssumptions.statusImmuneTypes,
                statusStackCaps: activeTargetAssumptions.statusStackCaps,
                hitLocation: getTargetHitLocationProfile(factionOn ? faction : "", targetProfileOverride),
                ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
            },
            cycles: 4,
        });
    }, [activeCalcWeapon, activeVileDischargeSelected, activeBuildEffects, factionOn, faction, activeTargetAssumptions, targetProfileOverride, conditionalState, expectedKillRatePerSecond]);
    const tennokaiTimeline = useMemo(() => {
        if (!activeCalcWeapon) return null;
        const supportedPair = findSupportedTennokaiAttackPair(activeCalcWeapon);
        const regularAttackIndex = supportedPair?.regularAttackIndex ?? activeCalcWeapon.attacks.findIndex((attack) => attack.name === "Normal Attack");
        const heavyAttackIndex = supportedPair?.heavyAttackIndex ?? activeCalcWeapon.attacks.findIndex((attack) =>
            attack.name === "Heavy Attack" || attack.name === "Heavy Slam Attack",
        );
        return calculateTennokaiAttackTimeline({
            weapon: activeCalcWeapon,
            mods: activeBuildEffects,
            targetFaction: factionOn ? faction : "",
            regularAttackIndex,
            heavyAttackIndex,
            regularHitsBetweenHeavy: tennokaiRegularHitsBetweenHeavy,
            blockedEnemyAttacksBetweenHeavy: tennokaiBlockedHitsBetweenHeavy,
            conditionalState,
            damageOptions: {
                isEximusTarget: targetProfileOverride?.isEximusTarget,
                targetHasOverguard: activeTargetAssumptions.overguard > 0,
                statusImmuneTypes: activeTargetAssumptions.statusImmuneTypes,
                statusStackCaps: activeTargetAssumptions.statusStackCaps,
                hitLocation: getTargetHitLocationProfile(factionOn ? faction : "", targetProfileOverride),
            },
            targetProfile: {
                health: activeTargetAssumptions.health,
                shields: activeTargetAssumptions.shields,
                overguard: activeTargetAssumptions.overguard,
                armor: activeTargetAssumptions.armor,
                baseArmorValue: targetProfileOverride?.armorBaseValue ?? activeTargetAssumptions.armor,
                armorLevelMultiplier: targetProfileOverride?.armorLevelMultiplier ?? 1,
                toxinBypassesShields: activeTargetAssumptions.toxinBypassesShields,
            },
            cycles: 8,
        });
    }, [activeCalcWeapon, activeBuildEffects, factionOn, faction, tennokaiRegularHitsBetweenHeavy, tennokaiBlockedHitsBetweenHeavy, conditionalState, targetProfileOverride, activeTargetAssumptions]);
    const finiteMetrics = useMemo(() => {
        if (!activeCalcWeapon || !activeMetrics || (
            activeMetrics.modded.strainInfectionCritDamageBonus <= 0 &&
            activeMetrics.modded.dreadfulKillshotBonus <= 0 &&
            activeMetrics.modded.deadlyManeuversHeadshotCritChanceBonus <= 0 &&
            !activeOverpressuredBurstSnapshotApplies
        )) {
            return activeMetrics;
        }
        return calculateBuild(activeCalcWeapon, activeBuildEffects, factionOn ? faction : "", {
            conditionalState: finitePelletEstimateConditionalState,
            isEximusTarget: targetProfileOverride?.isEximusTarget,
            targetHasOverguard: activeTargetAssumptions.overguard > 0,
            statusImmuneTypes: activeTargetAssumptions.statusImmuneTypes,
            statusStackCaps: activeTargetAssumptions.statusStackCaps,
            hitLocation: getTargetHitLocationProfile(factionOn ? faction : "", targetProfileOverride),
            ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
        });
    }, [activeCalcWeapon, activeMetrics, activeBuildEffects, factionOn, faction, finitePelletEstimateConditionalState, activeTargetAssumptions, expectedKillRatePerSecond, targetProfileOverride, activeOverpressuredBurstSnapshotApplies]);
    const activeNonSentientAttackDpsUnavailable = Boolean(
        (activeAttackModelLimitationBlocksScoring && (activeMetrics?.modded.ammoGateSatisfied ?? true)) ||
        activeMetrics?.modded.pelletHitEstimate,
    );
    const activeAttackDpsUnavailable = Boolean(
        activeNonSentientAttackDpsUnavailable || activeSentientIncisionUnsupportedTarget ||
        (activeBattacorAltFireSelected && goal !== "burst"),
    );
    const activeNonSentientSustainedDpsUnavailable = Boolean(
        activeNonSentientAttackDpsUnavailable ||
        activeBattacorAltFireSelected ||
        (activeOverpressuredRoundsSelected && activeCalcWeapon?.selectedAttackName === "Buckshot"),
    );
    const activeSustainedDpsUnavailable = Boolean(
        activeNonSentientSustainedDpsUnavailable ||
        activeSentientIncisionUnsupportedTarget ||
        activeSentientIncisionOverguardTimelineLimit ||
        activeBattacorAltFireSelected ||
        activeBurstOnlyAttackLimitation,
    );
    const currentBuildExportWithScoreContext = useMemo(() => {
        if (!currentBuildExport) return null;
        const calculated = currentBuildExport.calculated && activeMetrics && finiteMetrics
            ? {
                ...activeMetrics,
                sustainedDPS: finiteMetrics.sustainedDPS,
                modded: {
                    ...activeMetrics.modded,
                    dotDamagePerShot: finiteMetrics.modded.dotDamagePerShot,
                    dotDamagePerShotByType: finiteMetrics.modded.dotDamagePerShotByType,
                    dotDps: finiteMetrics.modded.dotDps,
                    dotDpsByType: finiteMetrics.modded.dotDpsByType,
                },
                meleeAverageDps: currentBuildExport.calculated.meleeAverageDps,
            }
            : currentBuildExport.calculated;
        const limitation = activeCalcWeapon?.selectedAttackModelLimitation;
        const burstOnlyLimitation = activeCalcWeapon?.selectedAttackBurstOnlyModelLimitation;
        return {
            ...currentBuildExport,
            calculated,
            scoreAvailability: {
                targetDamageAndDpsAvailable: !activeAttackDpsUnavailable,
                ...(activeAttackDpsUnavailable
                    ? {
                        reason: activeSentientIncisionUnsupportedTarget
                            ? "Sentient Incision needs a supported target faction or active Overguard to choose its adaptive element."
                            : activeBattacorAltFireSelected
                                ? "Battacor Alt-Fire is scored only for direct single-target Burst with a 1–3 current-charge snapshot."
                            : burstOnlyLimitation && goal !== "burst"
                                ? burstOnlyLimitation.reason
                            : limitation?.reason ?? "This attack's selected damage effect is not modeled for the current context.",
                        ...(activeSentientIncisionUnsupportedTarget
                            ? { sourceUrl: "https://wiki.warframe.com/w/Sentient_Incision" }
                            : limitation?.sourceUrl ? { sourceUrl: limitation.sourceUrl } : {}),
                    }
                    : {}),
                sustainedDpsAvailable: !activeSustainedDpsUnavailable,
                ...(activeSustainedDpsUnavailable
                    ? {
                        sustainedDpsReason: activeOverpressuredRoundsSelected && activeCalcWeapon?.selectedAttackName === "Buckshot"
                            ? "Overpressured Rounds' next-shot and magazine effects need attack history; the manual spread and Falloff Distance snapshot is Burst-only."
                            : activeBattacorAltFireSelected
                                ? "Battacor charge/refill history is not modeled; Alt-Fire has no scored sustained DPS."
                            : activeSentientIncisionUnsupportedTarget
                                ? "Sentient Incision needs a supported target faction or active Overguard to select its adaptive damage type."
                            : activeSentientIncisionOverguardTimelineLimit
                                ? "Sentient Incision selects Corrosive against the initial Overguard pool, then changes to the target faction element when Overguard breaks; that damage-type timeline is not modeled."
                            : burstOnlyLimitation
                                ? burstOnlyLimitation.reason
                                : limitation?.reason ?? "Sustained scoring is unavailable for this attack model.",
                    }
                    : {}),
                dotDpsAvailable: !activeSustainedDpsUnavailable,
                ...(activeSustainedDpsUnavailable
                    ? {
                        dotDpsReason: activeOverpressuredRoundsSelected && activeCalcWeapon?.selectedAttackName === "Buckshot"
                            ? "Overpressured Rounds' next-shot and magazine effects need attack history; the manual spread and Falloff Distance snapshot is Burst-only, and DoT DPS is unavailable."
                            : activeBattacorAltFireSelected
                                ? "Battacor charge/refill history is not modeled; Alt-Fire DoT DPS is unavailable."
                            : activeSentientIncisionUnsupportedTarget
                                ? "Sentient Incision needs a supported target faction or active Overguard to select its adaptive damage type; DoT DPS is unavailable."
                            : activeSentientIncisionOverguardTimelineLimit
                                ? "Sentient Incision's adaptive element changes when Overguard breaks; its sustained DoT timeline is not modeled."
                            : burstOnlyLimitation
                                ? burstOnlyLimitation.reason
                                : limitation?.reason ?? "DoT DPS is unavailable for this attack model.",
                    }
                    : {}),
                finiteTargetScoringAvailable: !activeFiniteAttackModelLimitationBlocksScoring,
                ...(activeFiniteAttackModelLimitationBlocksScoring
                    ? {
                        finiteTargetScoringReason: activeOverpressuredBurstSnapshotApplies
                            ? "The user-entered Overpressured Rounds spread and Falloff Distance snapshot applies only to manual Burst; cross-mode kill history is not simulated."
                            : activeBattacorAltFireSelected
                                ? "Battacor primary-fire kill and charge-refill history is not modeled; finite TTK and fixed-window scores are unavailable."
                            : activeSentientIncisionUnsupportedTarget
                                ? "Sentient Incision needs a supported target faction or active Overguard to choose its adaptive element."
                            : activeSentientIncisionOverguardTimelineLimit
                                ? "Sentient Incision changes from Corrosive to the target faction element when Overguard breaks; finite attack history is not modeled."
                            : burstOnlyLimitation
                                ? burstOnlyLimitation.reason
                                : limitation?.reason ?? "This attack does not have a supported finite target-scoring model.",
                    }
                    : {}),
            },
        };
    }, [currentBuildExport, activeMetrics, finiteMetrics, activeAttackDpsUnavailable, activeSustainedDpsUnavailable, activeOverpressuredRoundsSelected, activeFiniteAttackModelLimitationBlocksScoring, activeOverpressuredBurstSnapshotApplies, activeSentientIncisionUnsupportedTarget, activeSentientIncisionOverguardTimelineLimit, activeBattacorAltFireSelected, activeCalcWeapon, goal]);
    const attackDamageRampNote = activeCalcWeapon?.selectedAttackDamageRamp && activeMetrics
        ? `Damage ramps from ${fmt(activeCalcWeapon.selectedAttackDamageRamp.minimumDamageMultiplier * 100, 0)}% to 100% over ${fmt(activeCalcWeapon.selectedAttackDamageRamp.rampToFullSeconds, 2)}s. It starts decaying after ${fmt(activeCalcWeapon.selectedAttackDamageRamp.idleBeforeDecaySeconds, 2)}s idle and reaches the minimum over ${fmt(activeCalcWeapon.selectedAttackDamageRamp.decayToMinimumSeconds, 2)}s. Burst DPS averages the fresh magazine at ${fmt(activeMetrics.modded.freshMagazineDamageMultiplier * 100, 1)}%; sustained DPS uses the repeating-magazine level at ${fmt(activeMetrics.modded.sustainedDamageMultiplier * 100, 1)}%. The initial one-hit target estimate uses the minimum; sequence and finite-encounter estimates advance it per attack. The encounter applies the ramp to per-attack DoT/Blast seeds as an assumption; the Wiki does not specify seed inheritance separately.`
        : "";
    const initialTargetMetrics = useMemo(
        () => activeCalcWeapon ? calculateBuild(activeCalcWeapon, activeBuildEffects, factionOn ? faction : "", {
            conditionalState: { mode: "initial" },
            isEximusTarget: targetProfileOverride?.isEximusTarget,
            targetHasOverguard: activeTargetAssumptions.overguard > 0,
            statusImmuneTypes: activeTargetAssumptions.statusImmuneTypes,
            statusStackCaps: activeTargetAssumptions.statusStackCaps,
            hitLocation: getTargetHitLocationProfile(factionOn ? faction : "", targetProfileOverride),
            targetStatusState: "initial",
        }) : null,
        [activeCalcWeapon, activeBuildEffects, factionOn, faction, activeTargetAssumptions, targetProfileOverride],
    );
    const meleeAverageDps = useMemo(() => {
        if (
            !weapon || !usesMeleeDamageModel(weapon.category) || !initialTargetMetrics ||
            !meleeDpsInputs || activeSentientIncisionOverguardTimelineLimit
        ) return null;
        return calculateMeleeAverageDps(initialTargetMetrics.modded, {
            totalDamageMultiplier: meleeDpsInputs.totalDamageMultiplier,
            totalSlashProcMultiplier: meleeDpsInputs.totalSlashProcMultiplier,
            baseComboLengthSeconds: meleeDpsInputs.baseComboLengthSeconds,
        });
    }, [weapon, initialTargetMetrics, meleeDpsInputs, activeSentientIncisionOverguardTimelineLimit]);
    const encounterTargetMetrics = useMemo(
        () => activeCalcWeapon ? calculateBuildForExpectedEncounter(activeCalcWeapon, activeBuildEffects, factionOn ? faction : "", {
            conditionalState: finitePelletEstimateConditionalState,
            targetHasOverguard: activeTargetAssumptions.overguard > 0,
            statusImmuneTypes: targetStatusImmunities,
            statusStackCaps: targetProfileOverride?.statusStackCaps,
            hitLocation: getTargetHitLocationProfile(factionOn ? faction : "", targetProfileOverride),
            targetStatusState: "initial",
            ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
        }) : null,
        [activeCalcWeapon, activeBuildEffects, factionOn, faction, finitePelletEstimateConditionalState, activeTargetAssumptions, targetStatusImmunities, targetProfileOverride, expectedKillRatePerSecond],
    );
    const activeProcMixLabel = activeMetrics
        ? Object.entries(activeMetrics.modded.procChanceByType)
            .filter(([, chance]) => (chance ?? 0) > 0)
            .map(([type, chance]) => `${type[0].toUpperCase()}${type.slice(1)} ${fmt((chance ?? 0) * 100, 1)}%`)
            .join(" · ") || "No eligible status procs"
        : "—";
    const selectedEnemyProfile = useMemo(
        () => getEnemyProfile(selectedEnemyProfileId),
        [selectedEnemyProfileId],
    );
    const activeTargetAttackInput = useMemo<DirectTargetDamageInput | null>(() => {
        if (!activeMetrics) return null;
        const stats = activeMetrics.modded;
        const combinedArmorStrip = 1 - ((1 - stats.heatArmorStrip) * (1 - stats.corrosiveArmorStrip));
        return {
            damageByType: stats.damageBreakdownBeforePerStatus,
            health: activeTargetAssumptions.health,
            shields: activeTargetAssumptions.shields,
            overguard: activeTargetAssumptions.overguard,
            armor: activeTargetAssumptions.armor,
            armorDamageReductionMultiplier: Math.max(0, 1 - combinedArmorStrip),
            baseArmorValue: targetProfileOverride?.armorBaseValue ?? activeTargetAssumptions.armor,
            armorLevelMultiplier: targetProfileOverride?.armorLevelMultiplier ?? 1,
            shatteringImpactBaseArmorPerHit: stats.shatteringImpactBaseArmorPerHit,
            faction: factionOn ? faction : "",
            factionDamageBonus: stats.factionDamageBonus,
            viralHealthDamageBonus: stats.viralHealthDamageBonus,
            magneticDefenseDamageBonus: stats.magneticShieldDamageBonus,
            toxinBypassesShields: activeTargetAssumptions.toxinBypassesShields,
            damageRampRule: activeCalcWeapon?.selectedAttackDamageRamp,
            hitLocation: stats.hitLocation,
            expectedHitDamageMultiplier: avgHitDamageMultiplier(
                stats.critChance + stats.punctureCritChanceBonus,
                stats.critMultiplier + stats.coldCritDamageBonus,
                stats.nonCriticalHitDamageProcs,
                stats.hitLocation,
                stats.vigilanteCritTierEnhancementChance,
            ),
            critChance: stats.critChance + stats.punctureCritChanceBonus,
            critMultiplier: stats.critMultiplier + stats.coldCritDamageBonus,
            critTierEnhancementChance: stats.vigilanteCritTierEnhancementChance,
            nonCriticalHitDamageProcs: stats.nonCriticalHitDamageProcs,
            expectedProjectiles: stats.multishot,
            expectedDamageMultiplier: stats.damageWeightedMultishot,
            singleProjectileDamageBonus: stats.singleProjectileDamageBonus,
        };
    }, [activeMetrics, activeTargetAssumptions, activeCalcWeapon, factionOn, faction, targetProfileOverride]);
    const activeTargetAttackDamage = useMemo(() => {
        if (!activeTargetAttackInput || !activeMetrics || activeAttackModelLimitationBlocksScoring || !activeMetrics.modded.ammoGateSatisfied) return null;
        const stats = activeMetrics.modded;
        return calculateDirectDamageToInitialPools({
            ...activeTargetAttackInput,
            damageRampMultiplier: stats.firstAttackDamageMultiplier * stats.firstShotMagazineDamageMultiplier,
        });
    }, [activeTargetAttackInput, activeMetrics, activeAttackModelLimitationBlocksScoring]);
    const finiteTargetAttackInput = useMemo<DirectTargetDamageInput | null>(() => {
        if (!activeTargetAttackInput || !finiteMetrics) return null;
        const stats = finiteMetrics.modded;
        return {
            ...activeTargetAttackInput,
            armorDamageReductionMultiplier: (1 - stats.heatArmorStrip) * (1 - stats.corrosiveArmorStrip),
            expectedHitDamageMultiplier: avgHitDamageMultiplier(
                stats.critChance + stats.punctureCritChanceBonus,
                stats.critMultiplier + stats.coldCritDamageBonus,
                stats.nonCriticalHitDamageProcs,
                stats.hitLocation,
                stats.vigilanteCritTierEnhancementChance,
            ),
            critChance: stats.critChance + stats.punctureCritChanceBonus,
            critMultiplier: stats.critMultiplier + stats.coldCritDamageBonus,
            critTierEnhancementChance: stats.vigilanteCritTierEnhancementChance,
            nonCriticalHitDamageProcs: stats.nonCriticalHitDamageProcs,
        };
    }, [activeTargetAttackInput, finiteMetrics]);
    const activeTargetAttackSequence = useMemo(() => {
        if (
            !finiteTargetAttackInput ||
            !activeMetrics ||
            !finiteMetrics ||
            activeFiniteAttackModelLimitationBlocksScoring ||
            activeCalcWeapon?.selectedAttackAutoSpoolTimingLimitation
        ) return null;
        const stats = finiteMetrics.modded;
        return simulateDirectAttackSequence({
            ...finiteTargetAttackInput,
            enemyShieldGateHitMode: targetProfileOverride?.enemyShieldGateHitMode,
            initialAttackDelaySeconds: stats.initialAttackDelaySeconds,
            attackIntervalSeconds: 1 / Math.max(0.0001, stats.fireRate),
            autoSpoolCadenceRule: activeCalcWeapon?.selectedAttackAutoSpoolCadence,
            autoSpoolShotSequenceRule: activeCalcWeapon?.selectedAttackAutoSpoolShotSequence,
            shotsPerMagazine: stats.finiteShotsPerMag,
            attackCountLimit: !stats.ammoGateSatisfied
                ? 0
                : activeCalcWeapon?.selectedAttackIsIncarnon && activeCalcWeapon.selectedAttackIncarnonAmmoCapacity !== undefined
                    ? stats.finiteShotsPerMag
                    : undefined,
            infiniteAmmoActive: stats.infiniteAmmoActive,
            firstShotMagazineDamageBonus: stats.firstShotMagazineDamageBonus,
            lastShotMagazineDamageBonus: stats.lastShotMagazineDamageBonus,
            reloadDurationSeconds: activeCalcWeapon?.weaponType.trim().toLowerCase() === "bow" ? 0 : stats.reloadTimeWithoutDirectHitBuff,
            directHitReloadSpeedRule: stats.directHitReloadSpeedRule,
            critChance: stats.critChance + stats.punctureCritChanceBonus,
            critMultiplier: stats.critMultiplier + stats.coldCritDamageBonus,
            ...(activeCalcWeapon?.selectedAttackUsesMeleeComboMultiplier && activeCalcWeapon
                ? {
                    heavyAttackCombo: {
                        startingPoints: stats.meleeComboPointsBeforeHeavyAttack,
                        startingMultiplier: stats.meleeComboMultiplier,
                        pointsPerTier: getMeleeComboRules(activeCalcWeapon).pointsPerTier,
                        maxMultiplier: getMeleeComboRules(activeCalcWeapon).maxMultiplier,
                        heavyAttackEfficiency: stats.heavyAttackEfficiency,
                        initialComboPoints: stats.meleeInitialComboPoints,
                        startingCritChance: stats.critChance + stats.punctureCritChanceBonus,
                        critChancePerTier: stats.comboCritChancePerTier,
                        critDamageMultiplier: stats.critMultiplier + stats.coldCritDamageBonus,
                    },
                }
                : {}),
            ...stats.burstTiming,
        });
    }, [finiteTargetAttackInput, activeMetrics, finiteMetrics, activeCalcWeapon, targetProfileOverride, activeFiniteAttackModelLimitationBlocksScoring]);
    const activeTargetEncounterInput = useMemo<ExpectedWeaponEncounterInput | null>(() => {
        if (
            !encounterTargetMetrics ||
            activeFiniteAttackModelLimitationBlocksScoring ||
            activeCalcWeapon?.selectedAttackAutoSpoolTimingLimitation
        ) return null;
        const stats = encounterTargetMetrics.modded;
        return {
            damageByType: stats.damageBreakdownBeforePerStatus,
            rawDamageByType: stats.rawDamageBreakdownBeforePerStatus,
            baseDamageTotal: stats.baseDamageTotal,
            health: activeTargetAssumptions.health,
            shields: activeTargetAssumptions.shields,
            overguard: activeTargetAssumptions.overguard,
            maxShields: activeTargetAssumptions.shields,
            maxOverguard: activeTargetAssumptions.overguard,
            armor: activeTargetAssumptions.armor,
            baseArmorValue: targetProfileOverride?.armorBaseValue ?? activeTargetAssumptions.armor,
            armorLevelMultiplier: targetProfileOverride?.armorLevelMultiplier ?? 1,
            shatteringImpactBaseArmorPerHit: stats.shatteringImpactBaseArmorPerHit,
            faction: factionOn ? faction : "",
            factionDamageBonus: stats.factionDamageBonus,
            toxinBypassesShields: activeTargetAssumptions.toxinBypassesShields,
            enemyShieldGateHitMode: targetProfileOverride?.enemyShieldGateHitMode,
            damageRampRule: activeCalcWeapon?.selectedAttackDamageRamp,
            critChance: stats.critChance,
            critMultiplier: stats.critMultiplier,
            critTierEnhancementChance: stats.vigilanteCritTierEnhancementChance,
            nonCriticalHitDamageProcs: stats.nonCriticalHitDamageProcs,
            expectedProjectiles: stats.multishot,
            expectedDamageMultiplier: stats.damageWeightedMultishot,
            singleProjectileDamageBonus: stats.singleProjectileDamageBonus,
            initialAttackDelaySeconds: stats.initialAttackDelaySeconds,
            attackIntervalSeconds: 1 / Math.max(0.0001, stats.fireRate),
            autoSpoolCadenceRule: activeCalcWeapon?.selectedAttackAutoSpoolCadence,
            autoSpoolShotSequenceRule: activeCalcWeapon?.selectedAttackAutoSpoolShotSequence,
            shotsPerMagazine: stats.finiteShotsPerMag,
            attackCountLimit: !stats.ammoGateSatisfied
                ? 0
                : activeCalcWeapon?.selectedAttackIsIncarnon && activeCalcWeapon.selectedAttackIncarnonAmmoCapacity !== undefined
                    ? stats.finiteShotsPerMag
                    : undefined,
            infiniteAmmoActive: stats.infiniteAmmoActive,
            firstShotMagazineDamageBonus: stats.firstShotMagazineDamageBonus,
            lastShotMagazineDamageBonus: stats.lastShotMagazineDamageBonus,
            reloadDurationSeconds: activeCalcWeapon?.weaponType.trim().toLowerCase() === "bow" ? 0 : stats.reloadTimeWithoutDirectHitBuff,
            directHitReloadSpeedRule: stats.directHitReloadSpeedRule,
            ...stats.burstTiming,
            statusDurationMultiplier: stats.statusDurationMultiplier,
            ...(stats.nightwatchNapalm ? {
                nightwatchNapalm: {
                    directDamagePerProjectilePerTick: stats.nightwatchNapalm.directDamagePerProjectilePerTick,
                    heatProcChancePerTick: stats.nightwatchNapalm.heatProcChancePerTick,
                    heatStatusDurationSeconds: stats.nightwatchNapalm.heatStatusDurationSeconds,
                    heatDotDamagePerProcPerTick: stats.nightwatchNapalm.heatDotDamagePerProcPerTick,
                    heatDotAccumulatorDamagePerTick: stats.nightwatchNapalm.heatDotAccumulatorDamagePerTick,
                    heatDotDamagePerProcPerTickWhenExternallyInherited:
                        stats.nightwatchNapalm.heatDotDamagePerProcPerTickWhenExternallyInherited,
                    heatDotAccumulatorDamagePerTickWhenExternallyInherited:
                        stats.nightwatchNapalm.heatDotAccumulatorDamagePerTickWhenExternallyInherited,
                },
            } : {}),
            attachedAttackDamageSequence: stats.attachedAttackDamageSequence,
            targetStatusDamageVulnerabilityBonus: stats.targetStatusDamageVulnerabilityBonus,
            initialHeatStatusPresenceProbability: targetStartsWithHeat ? 1 : 0,
            dotDamagePerAttackByType: stats.dotDamagePerShotByType,
            dotDamagePerApplicationByType: Object.fromEntries(
                Object.entries(stats.dotDamagePerShotByType).flatMap(([rawType, damagePerAttack]) => {
                    const type = rawType as StatusDamageType;
                    const applications = stats.averageProcsPerShot * (stats.procChanceByType[type] ?? 0);
                    return applications > 0 ? [[type, damagePerAttack / applications]] : [];
                }),
            ) as Partial<Record<StatusDamageType, number>>,
            heatDotTickDamagePerProc: stats.dotTickDamagePerProcBeforeConditionOverloadByType.heat,
            heatDotAccumulatorDamagePerTick: stats.dotTickAccumulatorDamageByType.heat,
            heatDotTickDamagePerProcWhenExternallyInherited:
                stats.heatDotTickDamagePerProcWhenExternallyInherited,
            heatDotAccumulatorDamagePerTickWhenExternallyInherited:
                stats.heatDotAccumulatorDamagePerTickWhenExternallyInherited,
            dotSeedDamagePerApplicationByType: stats.dotDamagePerApplicationSeedByType,
            dotAccumulatorDamagePerApplicationByType: stats.dotDamagePerApplicationAccumulatorByType,
            statusProcWeightsByType: stats.damageBreakdownBeforePerStatus,
            statusRollsPerAttack: stats.multishot * stats.statusChance,
            forcedStatusApplicationsPerAttackByType: stats.unfilteredExtraProcsPerShot as Partial<Record<StatusDamageType, number>>,
            guaranteedForcedStatusApplicationsPerAttackByType: stats.guaranteedForcedProcsPerShot,
            statusImmuneTypes: targetStatusImmunities,
            statusStackCaps: targetProfileOverride?.statusStackCaps,
            blastStackHitDamagePerProc: stats.blastStackHitDamagePerProcBeforeConditionOverload,
            nearbyBlastEnemyCount: targetProfileOverride?.nearbyBlastEnemyCount,
            nearbyElectricGasEnemyCount: targetProfileOverride?.nearbyEnemyCount,
            nearbyGasOuterEnemyCount: targetProfileOverride?.nearbyGasOuterEnemyCount,
            magneticBreakElectricSourceMultiplier: stats.magneticBreakElectricSourceMultiplier,
            directDamagePerStatusBonus: stats.directDamagePerStatusBonus,
            conditionOverloadDamagePerStatusBonus: stats.conditionOverloadApplies
                ? stats.conditionOverloadDamagePerStatusBonus
                : 0,
            externalConditionOverloadStatusTypeCount: externalStatusTypeCount,
            externalStatusTypes,
            uniqueStatusProcsPerAttack: activeCalcWeapon?.uniqueStatusProcs,
            intrinsicDamagePerStatusBonus: stats.intrinsicDamagePerStatusBonus,
            intrinsicDamagePerStatusMode: stats.intrinsicDamagePerStatusMode,
            totalDamageBonus: stats.totalDamageBonus,
            timedConditionalDamageStacks: stats.timedConditionalDamageStacks,
        };
    }, [encounterTargetMetrics, activeCalcWeapon, factionOn, faction, activeTargetAssumptions, targetStatusImmunities, targetProfileOverride, externalStatusTypeCount, externalStatusTypes, targetStartsWithHeat, activeFiniteAttackModelLimitationBlocksScoring]);

    const [deferredEncounterEntry, setDeferredEncounterEntry] = useState<{
        input: ExpectedWeaponEncounterInput;
        result: ExpectedWeaponEncounterResult;
    } | null>(null);

    useEffect(() => {
        if (!activeTargetEncounterInput || hasPendingGalvanizedKillRate) return;
        let cancelled = false;
        const input = activeTargetEncounterInput;
        void simulateExpectedWeaponEncounterAsync(input).then((result) => {
            if (!cancelled) {
                setDeferredEncounterEntry({ input, result });
            }
        });
        return () => {
            cancelled = true;
        };
    }, [activeTargetEncounterInput, hasPendingGalvanizedKillRate]);

    const activeTargetEncounter =
        activeTargetEncounterInput && deferredEncounterEntry?.input === activeTargetEncounterInput
            ? deferredEncounterEntry.result
            : null;
    const activeAttackEventLabel = activeCalcWeapon && isBurstTriggerType(activeCalcWeapon.trigger) ? "rounds" : "attacks";
    const selectedAttackOutOfRange = activeMetrics?.modded.attackDamageFalloff?.isOutOfRangeMiss === true;
    const activeEncounterStatusSummary = activeTargetEncounter
        ? Object.entries(activeTargetEncounter.statusApplicationsByType)
            .filter(([, count]) => (count ?? 0) >= 0.01)
            .map(([type, count]) => `${type[0].toUpperCase()}${type.slice(1)} ${fmt(count ?? 0, 1)}`)
            .join(" · ") || "None"
        : "—";
    const swipeTargetSummary = weapon?.tags.includes("KAVAT_WEAPON") && nearbySwipeTargetCount > 0
        ? ` · +${nearbySwipeTargetCount} Swipe group target${nearbySwipeTargetCount === 1 ? "" : "s"}`
        : "";
    const vulcanBlitzTargetSummary = weapon?.name === "Jat Kittag" && nearbyVulcanBlitzEnemyCount > 0
        ? ` · +${nearbyVulcanBlitzEnemyCount} Vulcan Blitz neighbor${nearbyVulcanBlitzEnemyCount === 1 ? "" : "s"} at ${nearbyVulcanBlitzAverageDistanceMeters.toFixed(1)}m`
        : "";
    const acidShellsTargetSummary = (weapon?.name === "Sobek" || weapon?.name === "Kuva Sobek") && nearbyAcidShellsEnemyCount > 0
        ? ` · +${nearbyAcidShellsEnemyCount} Acid Shells neighbor${nearbyAcidShellsEnemyCount === 1 ? "" : "s"} at ${nearbyAcidShellsAverageDistanceMeters.toFixed(1)}m`
        : "";
    const thermomagneticShellsTargetSummary = weapon && ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name) && nearbyThermomagneticShellsEnemyCount > 0
        ? ` · +${nearbyThermomagneticShellsEnemyCount} Thermagnetic Shells neighbor${nearbyThermomagneticShellsEnemyCount === 1 ? "" : "s"} at ${nearbyThermomagneticShellsAverageDistanceMeters.toFixed(1)}m`
        : "";
    const combustionBeamTargetSummary = activeCalcWeapon?.selectedAttackName === "Normal Attack" &&
        activeCalcWeapon.selectedAttackIsAreaDamage === false &&
        weapon?.tags.includes("BEAM") && nearbyCombustionBeamEnemyCount > 0
        ? ` · +${nearbyCombustionBeamEnemyCount} Combustion Beam neighbor${nearbyCombustionBeamEnemyCount === 1 ? "" : "s"} at ${nearbyCombustionBeamAverageDistanceMeters.toFixed(1)}m`
        : "";
    const activeTargetSummary = selectedEnemyProfile
        ? `${selectedEnemyProfile.name} · level ${getSteelPathEnemyLevel(enemyCurrentLevel, isSteelPath)}${isSteelPath ? " Steel Path" : ""}${punctureVipStackCap ? " · Overguarded VIP (3 Puncture stacks)" : ""}${nearbyEnemyCount > 0 ? ` · +${nearbyEnemyCount} Electric/Gas/Vile ≤3m` : ""}${nearbyGasOuterEnemyCount > 0 ? ` · +${nearbyGasOuterEnemyCount} Gas/Vile 3–6m` : ""}${nearbyBlastEnemyCount > 0 ? ` · +${nearbyBlastEnemyCount} Blast` : ""}${swipeTargetSummary}${vulcanBlitzTargetSummary}${acidShellsTargetSummary}${thermomagneticShellsTargetSummary}${combustionBeamTargetSummary}`
        : useCustomTargetStats && targetProfileOverride
        ? `${scaleCustomTargetByLevel ? `Custom target · level ${getSteelPathEnemyLevel(enemyCurrentLevel, isSteelPath)}${isSteelPath ? " Steel Path" : ""}` : "Custom current-level target pools"}${factionOn ? ` · ${faction} damage modifiers` : ""}${punctureVipStackCap ? " · Overguarded VIP (3 Puncture stacks)" : ""}${nearbyEnemyCount > 0 ? ` · +${nearbyEnemyCount} Electric/Gas/Vile ≤3m` : ""}${nearbyGasOuterEnemyCount > 0 ? ` · +${nearbyGasOuterEnemyCount} Gas/Vile 3–6m` : ""}${nearbyBlastEnemyCount > 0 ? ` · +${nearbyBlastEnemyCount} Blast` : ""}${swipeTargetSummary}${vulcanBlitzTargetSummary}${acidShellsTargetSummary}${thermomagneticShellsTargetSummary}${combustionBeamTargetSummary}`
        : factionOn
            ? `${faction} synthetic faction estimate${swipeTargetSummary}${vulcanBlitzTargetSummary}${acidShellsTargetSummary}${combustionBeamTargetSummary}`
            : `Balanced synthetic target estimate${swipeTargetSummary}${vulcanBlitzTargetSummary}${acidShellsTargetSummary}${combustionBeamTargetSummary}`;
    const activeDamageTypeSources = useMemo(
        () => activeCalcWeapon ? buildDamageTypeSourceDescriptions(activeCalcWeapon, activeBuildEffects, activeBuildEffectSourceLabels) : {},
        [activeCalcWeapon, activeBuildEffects, activeBuildEffectSourceLabels],
    );

    const capacity = useMemo(() => {
        if (!weapon) return null;
        return computeCapacity(capacityCfg, allPolsForCap.map(p => ({ polarity: p })), allSlotsForCap, allRanksForCap);
    }, [weapon, allSlotsForCap, allPolsForCap, allRanksForCap, capacityCfg]);
    const displayedCapacity = useMemo(() => {
        if (!capacity) return null;
        const total = capacity.totalCapacity + capacity.auraGrant;
        const remaining = capacity.remainingCapacity;
        const used = total - remaining;
        return { total, used, remaining, over: capacity.overCapacity };
    }, [capacity]);

    return {
        allSlotsForCap,
        allPolsForCap,
        allRanksForCap,
        activeBuildEffects,
        activeEnergyChannelBonusDamagePerEnergy,
        activeEnergyChannelMaximumBonusDamage,
        activeAvengingTruthDamageAbsorptionFraction,
        activeFluxOverdriveMaximumOscillatingStatusChancePercent,
        activeAccuracyAffectingEffect,
        activeSentientBarrageSelected,
        activeOverpressuredRoundsSelected,
        activeOverpressuredRoundsSpreadSnapshot,
        activeOverpressuredBurstSnapshotApplies,
        activeUnsupportedSpreadModifier,
        activePelletHitEstimateEnabled,
        activeTargetAssumptions,
        activeBattacorAltFireSelected,
        activeBurstOnlyAttackLimitation,
        activeSentientIncisionSelected,
        activeSentientIncisionUnsupportedTarget,
        activeSentientIncisionOverguardTimelineLimit,
        sentientSurgeRefillPerKill,
        sentientSurgeActiveTendrils,
        hasActiveProtonJet,
        hasActiveProtonSnap,
        activeProtonSnapConditional,
        expectedKillRatePerSecond,
        activeMetrics,
        activeStaticDischargeSelected,
        staticDischargeCycle,
        activeBuildHasTennokai,
        tennokaiGoalAvailable,
        vileDischargeGoalAvailable,
        activeVileDischargeSelected,
        vileDischargeTimeline,
        tennokaiTimeline,
        finiteMetrics,
        activeNonSentientAttackDpsUnavailable,
        activeAttackDpsUnavailable,
        activeNonSentientSustainedDpsUnavailable,
        activeSustainedDpsUnavailable,
        currentBuildExportWithScoreContext,
        attackDamageRampNote,
        meleeAverageDps,
        encounterTargetMetrics,
        activeProcMixLabel,
        selectedEnemyProfile,
        activeTargetAttackDamage,
        activeTargetAttackSequence,
        activeTargetEncounter,
        activeAttackEventLabel,
        selectedAttackOutOfRange,
        activeEncounterStatusSummary,
        activeTargetSummary,
        activeDamageTypeSources,
        displayedCapacity,
    };
}
