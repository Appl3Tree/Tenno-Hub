import type { WeaponEntry, WeaponForcedProcType } from "../catalog/weaponCatalog";
import {
    clampMeleeComboMultiplier,
    getHeavyAttackRetainedComboPoints,
    getMeleeComboPointsAtTier,
    getMeleeInnateInitialComboPoints,
    getInitialMeleeComboMultiplier,
    usesMeleeDamageModel,
    withSelectedAttack,
} from "../catalog/weaponRules";
import type { ConditionalEffect, ModEffect, NonCriticalHitDamageProc } from "../catalog/modCatalog";
import {
    DAMAGE_TYPES,
    STATUS_DAMAGE_TYPES,
    STATUS_EFFECT_RULES,
    blastStackExpiryDamage,
    countFiniteEncounterStatusTicks,
    countStatusDamageTicks,
    gasCloudRadiusFromStacks,
    probabilityAtLeastOneStatusProc,
    quantizeBaseCriticalDamageMultiplier,
    quantizeDamageContribution,
    statusDotTickDamage,
    type DamageType,
    type StatusDamageType,
} from "./damageRuleset";
import { calculateDamageRampMultipliers } from "./weaponDamageRamp";
import { getSentientIncisionDamageType } from "./sentientIncision";
import { getAutoSpoolMagazineAttackCount, getFullySpooledMagazineAttackCount } from "./weaponAutoSpool";
import { filterExternalStatusTypesForTarget, isUniqueStatusType, unionUniqueStatusTypes } from "./uniqueStatusRules";
import {
    AIMING_UPTIME_ASSUMPTION,
    DEFAULT_CONDITIONAL_STATE,
    HIT_RATE_ASSUMPTION,
    calculateAvengingTruthStoredDamage,
    calculateEnergyChannelNextHitBonusDamage,
    dreadfulKillshotBonusFromCurrentHealth,
    estimateConditionalStackFactor,
    estimateConditionalUptime,
    estimateNonCriticalNoStatusHitGroupProbability,
    estimatePelletHits,
    necrophagicVigorBonusFromHealthDrained,
    normalizeAvengingTruthIncomingDamageBlocked,
    normalizeBattacorAltFireChargeCount,
    normalizeCriticalMutationPriorKills,
    normalizeCriticalPrecisionHeadshotProjectiles,
    normalizeDeadlyManeuversShotsRemaining,
    normalizeDreadfulKillshotCurrentHealth,
    normalizeEnergyChannelEnergySpent,
    normalizeFluxOverdriveOscillatingStatusChancePercent,
    normalizeHitShare,
    normalizeNecrophagicVigorHealthDrained,
    normalizeOverpressuredRoundsSpreadSnapshot,
    normalizeStrainInfectionCystCount,
    probabilityAtLeastOnePoissonArrival,
    scaleForStacks,
    scaleLinearCap,
    withoutBurstOnlyConditionalAssumptions,
} from "./damageCalcConditionals";
import {
    avgHitDamageMultiplier,
    calculateAttackDamageFalloff,
    combineElementQueue,
    effectiveBurstFireRate,
    effectiveFireRate,
    emptyBreakdown,
    getHitLocationDotDamageMultiplier,
    isBowWeapon,
    moddedChargeTimeSeconds,
    totalDamageOf,
} from "./damageCalcHitMath";
import type {
    ConditionalStackEstimationContext,
    DamageCalculationOptions,
    DamageKey,
    DamageMetrics,
    HitLocationDamageProfile,
    ModdedWeaponStats,
    TimedConditionalDamageStack,
} from "./damageCalcTypes";
import {
    DAMAGE_KEYS,
    EMPTY_EXTERNAL_STATUS_TYPE_SET,
    EMPTY_WEAPON_UNIQUE_STATUS_TYPES,
    PRIMARY_ELEMENTS,
    getMaximumEffectNumber,
    getModdedBurstTiming,
    getNormalizedPrimaryElementOrder,
} from "./damageCalcTypes";

function moddedMagazineSize(baseMagazineSize: number, percentageBonus: number, flatBonus: number): number {
    // The Wiki applies percentage capacity to the base before flat rounds and
    // rounds non-integer magazines to the nearest whole number.
    // https://wiki.warframe.com/w/Upgrade
    // https://wiki.warframe.com/w/Primed_Slip_Magazine
    return Math.max(1, Math.round(baseMagazineSize * (1 + percentageBonus) + flatBonus));
}

export function calculateBuild(
    weapon: WeaponEntry,
    mods: (ModEffect | null)[],
    targetFaction = "",
    options: DamageCalculationOptions = {},
): DamageMetrics {
    const statusImmuneTypes = options.statusImmuneTypes instanceof Set
        ? options.statusImmuneTypes
        : new Set(options.statusImmuneTypes ?? []);
    const conditionalState = options.conditionalState ?? DEFAULT_CONDITIONAL_STATE;
    const tennokaiAttackProbability = usesMeleeDamageModel(weapon.category) &&
        weapon.selectedAttackUsesMeleeComboMultiplier === true
        ? Math.max(0, Math.min(1, Number.isFinite(conditionalState.tennokaiAttackProbability)
            ? conditionalState.tennokaiAttackProbability ?? 0
            : conditionalState.tennokaiAttackActive === true ? 1 : 0))
        : 0;
    const tennokaiAttackActive = tennokaiAttackProbability > 0;
    const tennokaiKillChainProbability = tennokaiAttackActive
        ? Math.max(0, Math.min(1, Number.isFinite(conditionalState.tennokaiKillChainProbability)
            ? conditionalState.tennokaiKillChainProbability ?? 0
            : conditionalState.tennokaiKillChainActive === true ? 1 : 0))
        : 0;
    const tennokaiKillChainActive = tennokaiKillChainProbability > 0;
    const strainInfectionCystsAtImpact = normalizeStrainInfectionCystCount(
        conditionalState.strainInfectionCystsAtImpact,
    );
    const dreadfulKillshotCurrentHealth = normalizeDreadfulKillshotCurrentHealth(
        conditionalState.dreadfulKillshotCurrentHealth,
    );
    const necrophagicVigorHealthDrained = normalizeNecrophagicVigorHealthDrained(
        conditionalState.necrophagicVigorHealthDrained,
    );
    const deadlyManeuversShotsRemaining = normalizeDeadlyManeuversShotsRemaining(
        conditionalState.deadlyManeuversShotsRemaining,
    );
    const criticalPrecisionHeadshotProjectiles = normalizeCriticalPrecisionHeadshotProjectiles(
        conditionalState.criticalPrecisionHeadshotProjectiles,
    );
    const unseenDreadInvisibilityActive = conditionalState.unseenDreadInvisibilityActive === true;
    const criticalMutationPriorKills = normalizeCriticalMutationPriorKills(conditionalState.criticalMutationPriorKills);
    const fluxOverdriveOscillatingStatusChancePercent = normalizeFluxOverdriveOscillatingStatusChancePercent(
        conditionalState.fluxOverdriveOscillatingStatusChancePercent,
    );
    const energyChannelEnergySpent = normalizeEnergyChannelEnergySpent(conditionalState.energyChannelEnergySpent);
    const avengingTruthIncomingDamageBlocked = normalizeAvengingTruthIncomingDamageBlocked(
        conditionalState.avengingTruthIncomingDamageBlocked,
    );
    const fluxOverdriveMaximumOscillatingStatusChanceBonus = fluxOverdriveOscillatingStatusChancePercent > 0
        ? getMaximumEffectNumber(mods, "fluxOverdriveMaxOscillatingStatusChanceBonus")
        : 0;
    const fluxOverdriveOscillatingStatusChanceBonus = Math.min(
        fluxOverdriveOscillatingStatusChancePercent / 100,
        fluxOverdriveMaximumOscillatingStatusChanceBonus,
    );
    const fluxOverdriveStatusChanceMultiplier = 1 + fluxOverdriveOscillatingStatusChanceBonus;
    const battacorAltFireChargeCount = normalizeBattacorAltFireChargeCount(conditionalState.battacorAltFireChargeCount);
    const attackDamageFalloff = calculateAttackDamageFalloff(
        weapon,
        mods,
        conditionalState.attackFalloffDistanceMeters,
        weapon.name.toLowerCase() === "efv-5 jupiter" &&
            weapon.selectedAttackName?.toLowerCase() === "buckshot" &&
            normalizeOverpressuredRoundsSpreadSnapshot(
                conditionalState.overpressuredRoundsSpreadMinimumDegrees,
                conditionalState.overpressuredRoundsSpreadMaximumDegrees,
            ) !== null,
    );
    const attackDamageFalloffMultiplier = attackDamageFalloff?.damageMultiplier ?? 1;
    const attackCanHitTarget = attackDamageFalloff?.isOutOfRangeMiss !== true;
    const killStackContext = Number.isFinite(options.expectedKillRatePerSecond)
        ? { expectedKillRatePerSecond: Math.max(0, options.expectedKillRatePerSecond ?? 0) }
        : undefined;
    const canHeadshot = (weapon.category === "Primary" || weapon.category === "Secondary" || weapon.category === "Arch-Gun") &&
        weapon.selectedAttackIsAreaDamage !== true &&
        options.hitLocation?.canHeadshot !== false;
    const conditionalTriggerContext: ConditionalStackEstimationContext = {
        headshotHitRate: canHeadshot ? normalizeHitShare(options.hitLocation?.headshotRate) : 0,
        headIsWeakPoint: options.hitLocation?.headIsWeakPoint === true,
        isPrimaryFire: !weapon.selectedAttackName || !/\balt[- ]?fire\b/i.test(weapon.selectedAttackName),
        isEximusTarget: options.isEximusTarget === true,
        ...(killStackContext ?? {}),
    };
    const infiniteAmmoActive = !!weapon.hasGaleForceAmmoPassive && (
        conditionalState.mode === "fullyStacked" ||
        (conditionalState.mode === "custom" && (conditionalState.externalStacks ?? 0) > 0)
    );
    const ignoresReloadAndMagazine = !!weapon.isExalted || !!weapon.selectedAttackIsIncarnon;
    const supportsAmmoEfficiency = !usesMeleeDamageModel(weapon.category) && !weapon.isExalted && !weapon.selectedAttackIsIncarnon;
    let damageBonus = 0;
    let tennokaiDamageBonus = 0;
    let tennokaiChainedDamageBonus = 0;
    let tennokaiCritDamageBonus = 0;
    let tennokaiStatusChanceBonus = 0;
    let physicalDamageConversion: ModEffect["physicalDamageConversion"];
    let elementalDamageConversion: ModEffect["elementalDamageConversion"];
    let forcedImpactProcsPerMeleeHit = 0;
    let slamAttackDamageBonus = 0;
    let firstShotMagazineDamageBonus = 0;
    let lastShotMagazineDamageBonus = 0;
    let springLoadedBroadheadDamageBonus = 0;
    let springLoadedBroadheadMinDistanceMeters = 0;
    let shatteringImpactBaseArmorPerHit = 0;
    let impactBonus = 0;
    let punctureBonus = 0;
    let slashBonus = 0;
    let critChanceBonus = 0;
    let vigilanteSetModCount = 0;
    let gladiatorSetModCount = 0;
    let niraSetModCount = 0;
    let comboCritChanceBonus = 0;
    let finalCritChanceBonus = 0;
    let critMultBonus = 0;
    let strainInfectionCritDamagePerCyst = 0;
    let strainFeverDamagePerCyst = 0;
    let dreadfulKillshotDamageAndStatusPer75Health = 0;
    let necrophagicVigorCritChanceAndDamagePer20HealthDrained = 0;
    let deadlyManeuversHeadshotCritChanceBonus = 0;
    let criticalPrecisionCritChancePerHeadshot = 0;
    let unseenDreadCritDamageBonusPerRank = 0;
    let criticalMutationCritChanceAndDamagePerKill = 0;
    let sentientBarrageCritChanceAndDamageBonusPerRank = 0;
    let finalCritMultiplierBonus = 0;
    let headshotMultiplierBonus = 0;
    let bodyshotDamageBonus = 0;
    let weakPointDamageBonus = 0;
    let weakPointCritChanceBonus = 0;
    const nonCriticalHitDamageProcs: NonCriticalHitDamageProc[] = [];
    let statusChanceBonus = 0;
    let areaDamageStatusChanceBonus = 0;
    let volatileVariantInstantExplosion = false;
    let comboStatusChanceBonus = 0;
    let finalStatusChanceBonus = 0;
    let multishotBonus = 0;
    let multishotDamageBonus = 0;
    let multishotModLocked = false;
    let fireRateBonus = 0;
    let chargeRateBonus = 0;
    let fireRateLocked = false;
    let magazineBonus = 0;
    let magazineCapacityFlatBonus = 0;
    let reloadSpeedBonus = 0;
    let directHitReloadSpeedBonus = 0;
    let directHitReloadSpeedDurationSeconds = 0;
    let sentientIncisionDamageBonus = 0;
    let ammoEfficiencyBonus = 0;
    let attackSpeedBonus = 0;
    let gasBonus = 0;
    let perHitCritChanceBonus = 0;
    let nextMagazineStatusChancePerShot = 0;
    let nextMagazineMultishotPerShot = 0;
    let nextMagazineMaxStacks = 0;
    let factionDamageBonus = 0;
    let impactStatusAppliesMagneticChance = 0;
    let impactStatusAppliesSlashChance = 0;
    let impactStatusExtraProcLowFireRateThreshold = 0;
    let impactStatusExtraProcLowFireRateMultiplier = 1;
    let critAppliesSlashChance = 0;
    let aoeElementalStatusSpreadChance = 0;
    let aoeElementalStatusSpreadRadius = 0;
    let directDamagePerStatusBonus = 0;
    let conditionOverloadDamagePerStatusBonus = 0;
    const conditionalEffects: Array<{
        effect: ConditionalEffect;
        sourceModIndex: number;
        sourceEffectIndex: number;
    }> = [];

    const orderedPrimaryElementBonuses: Array<{ type: DamageKey; value: number; order: number }> = [];
    const conditionalPrimaryElementBonuses: Array<{ type: DamageKey; value: number; order: number }> = [];
    const directBonusBreakdown = emptyBreakdown();
    let statusDamageBonus = 0;
    let targetStatusDamageVulnerabilityBonus = 0;
    const targetFactionKey = targetFaction.toLowerCase();
    let firstSacrificialSetMemberId: string | undefined;
    let secondSacrificialSetMemberId: string | undefined;
    for (const effect of mods) {
        if (!effect?.sacrificialSetModCount) continue;
        const memberId = effect.sacrificialSetModId;
        if (!memberId || memberId === firstSacrificialSetMemberId || memberId === secondSacrificialSetMemberId) {
            continue;
        }
        if (firstSacrificialSetMemberId === undefined) firstSacrificialSetMemberId = memberId;
        else if (secondSacrificialSetMemberId === undefined) secondSacrificialSetMemberId = memberId;
    }
    // Only whether zero, one, or at least two distinct members are present matters.
    const sacrificialSetModCount = secondSacrificialSetMemberId ? 2 : firstSacrificialSetMemberId ? 1 : 0;
    const sacrificialSetBonusActive = weapon.category === "Melee" && sacrificialSetModCount === 2;

    for (let index = 0; index < mods.length; index++) {
        const selectedEffect = mods[index];
        if (!selectedEffect) continue;
        const e = sacrificialSetBonusActive && selectedEffect.sacrificialSetModCount > 0
            ? {
                ...selectedEffect,
                damageBonus: (selectedEffect.damageBonus ?? 0) * 1.25,
                critChanceBonus: (selectedEffect.critChanceBonus ?? 0) * 1.25,
                heavyAttackCritChanceBonus: (selectedEffect.heavyAttackCritChanceBonus ?? 0) * 1.25,
                factionDamageBonus: (selectedEffect.factionDamageBonus ?? 0) * 1.25,
            }
            : selectedEffect;
        damageBonus += e.damageBonus ?? 0;
        if (
            tennokaiAttackActive &&
            e.tennokaiEnabled === true
        ) {
            const eventBonusWeight = tennokaiAttackProbability;
            const chainedBonusWeight = eventBonusWeight * tennokaiKillChainProbability;
            tennokaiDamageBonus += (e.tennokaiDamageBonus ?? 0) * eventBonusWeight;
            damageBonus += (e.tennokaiDamageBonus ?? 0) * eventBonusWeight;
            tennokaiChainedDamageBonus += (e.tennokaiChainedDamageBonus ?? 0) * chainedBonusWeight;
            damageBonus += (e.tennokaiChainedDamageBonus ?? 0) * chainedBonusWeight;
            tennokaiCritDamageBonus += (e.tennokaiCritDamageBonus ?? 0) * eventBonusWeight;
            tennokaiStatusChanceBonus += (e.tennokaiStatusChanceBonus ?? 0) * eventBonusWeight;
            critMultBonus += (e.tennokaiCritDamageBonus ?? 0) * eventBonusWeight;
            statusChanceBonus += (e.tennokaiStatusChanceBonus ?? 0) * eventBonusWeight;
        }
        if (weapon.category === "Melee" && weapon.selectedAttackUsesSlamDamageBonus !== true) {
            sentientIncisionDamageBonus += e.sentientIncisionDamageBonus ?? 0;
        }
        headshotMultiplierBonus += e.headshotMultiplierBonus ?? 0;
        bodyshotDamageBonus += e.bodyshotDamageBonus ?? 0;
        weakPointDamageBonus += e.weakPointDamageBonus ?? 0;
        weakPointCritChanceBonus += e.weakPointCritChanceBonus ?? 0;
        physicalDamageConversion ??= e.physicalDamageConversion;
        elementalDamageConversion ??= e.elementalDamageConversion;
        if (weapon.category === "Companion" && weapon.uniqueName.includes("/BeastWeapons/")) {
            forcedImpactProcsPerMeleeHit += e.forcedImpactProcsPerMeleeHit ?? 0;
        }
        if (weapon.selectedAttackUsesSlamDamageBonus === true) {
            slamAttackDamageBonus += e.slamAttackDamageBonus ?? 0;
        }
        lastShotMagazineDamageBonus += e.lastShotMagazineDamageBonus ?? 0;
        springLoadedBroadheadMinDistanceMeters = Math.max(
            springLoadedBroadheadMinDistanceMeters,
            e.springLoadedBroadheadMinDistanceMeters ?? 0,
        );
        if (
            Number.isFinite(conditionalState.targetDistanceMeters) &&
            (conditionalState.targetDistanceMeters ?? 0) > (e.springLoadedBroadheadMinDistanceMeters ?? 0)
        ) {
            springLoadedBroadheadDamageBonus += e.springLoadedBroadheadDamageBonus ?? 0;
        }
        shatteringImpactBaseArmorPerHit += e.shatteringImpactBaseArmorPerHit ?? 0;
        if (weapon.selectedAttackUsesMeleeComboMultiplier === true) {
            damageBonus += e.heavyAttackDamageBonus ?? 0;
        }
        firstShotMagazineDamageBonus += e.firstShotMagazineDamageBonus ?? 0;
        impactBonus += e.impactBonus ?? 0;
        punctureBonus += e.punctureBonus ?? 0;
        slashBonus += e.slashBonus ?? 0;
        critChanceBonus += e.critChanceBonus ?? 0;
        vigilanteSetModCount += e.vigilanteSetModCount ?? 0;
        gladiatorSetModCount += e.gladiatorSetModCount ?? 0;
        niraSetModCount += e.niraSetModCount ?? 0;
        if (weapon.selectedAttackUsesHeavyAttackCritChance === true) {
            critChanceBonus += e.heavyAttackCritChanceBonus ?? 0;
        }
        if (weapon.selectedAttackIsSlideAttack === true) {
            critChanceBonus += e.slideAttackCritChanceBonus ?? 0;
        }
        nonCriticalHitDamageProcs.push(...(e.nonCriticalHitDamageProcs ?? []));
        comboCritChanceBonus += e.comboCritChanceBonus ?? 0;
        finalCritChanceBonus += e.finalCritChanceBonus ?? 0;
        critMultBonus += e.critMultBonus ?? 0;
        strainInfectionCritDamagePerCyst += e.strainInfectionCritDamagePerCyst ?? 0;
        strainFeverDamagePerCyst += e.strainFeverDamagePerCyst ?? 0;
        dreadfulKillshotDamageAndStatusPer75Health += e.dreadfulKillshotDamageAndStatusPer75Health ?? 0;
        necrophagicVigorCritChanceAndDamagePer20HealthDrained += e.necrophagicVigorCritChanceAndDamagePer20HealthDrained ?? 0;
        deadlyManeuversHeadshotCritChanceBonus += e.deadlyManeuversHeadshotCritChanceBonus ?? 0;
        criticalPrecisionCritChancePerHeadshot += e.criticalPrecisionCritChancePerHeadshot ?? 0;
        unseenDreadCritDamageBonusPerRank += e.unseenDreadCritDamageBonus ?? 0;
        criticalMutationCritChanceAndDamagePerKill += e.criticalMutationCritChanceAndDamagePerKill ?? 0;
        sentientBarrageCritChanceAndDamageBonusPerRank += e.sentientBarrageCritChanceAndDamageBonus ?? 0;
        finalCritMultiplierBonus += e.finalCritMultiplierBonus ?? 0;
        statusChanceBonus += e.statusChanceBonus ?? 0;
        areaDamageStatusChanceBonus += e.areaDamageStatusChanceBonus ?? 0;
        volatileVariantInstantExplosion ||= e.volatileVariantInstantExplosion === true;
        comboStatusChanceBonus += e.comboStatusChanceBonus ?? 0;
        finalStatusChanceBonus += e.finalStatusChanceBonus ?? 0;
        multishotBonus += e.multishotBonus ?? 0;
        multishotDamageBonus += e.multishotDamageBonus ?? 0;
        multishotModLocked ||= e.multishotLocked === true;
        fireRateBonus += e.fireRateBonus ?? 0;
        chargeRateBonus += e.chargeRateBonus ?? 0;
        fireRateLocked ||= e.fireRateLocked === true;
        if (!ignoresReloadAndMagazine) {
            magazineBonus += e.magazineBonus ?? 0;
            magazineCapacityFlatBonus += e.magazineCapacityFlatBonus ?? 0;
            reloadSpeedBonus += e.reloadSpeedBonus ?? 0;
            if (
                weapon.selectedAttackName === "Grenade Impact" &&
                weapon.selectedAttackIsAreaDamage === false
            ) {
                directHitReloadSpeedBonus += e.directHitReloadSpeedBonus ?? 0;
                directHitReloadSpeedDurationSeconds = Math.max(
                    directHitReloadSpeedDurationSeconds,
                    e.directHitReloadSpeedDurationSeconds ?? 0,
                );
            }
        }
        if (supportsAmmoEfficiency) {
            ammoEfficiencyBonus += e.ammoEfficiencyBonus ?? 0;
        }
        attackSpeedBonus += e.attackSpeedBonus ?? 0;
        gasBonus += e.gasBonus ?? 0;
        perHitCritChanceBonus += e.perHitCritChanceBonus ?? 0;
        nextMagazineStatusChancePerShot += e.nextMagazineStatusChancePerShot ?? 0;
        nextMagazineMultishotPerShot += e.nextMagazineMultishotPerShot ?? 0;
        nextMagazineMaxStacks = Math.max(nextMagazineMaxStacks, e.nextMagazineMaxStacks ?? 0);
        impactStatusAppliesMagneticChance += e.impactStatusAppliesMagneticChance ?? 0;
        impactStatusAppliesSlashChance += e.impactStatusAppliesSlashChance ?? 0;
        impactStatusExtraProcLowFireRateThreshold = Math.max(impactStatusExtraProcLowFireRateThreshold, e.impactStatusExtraProcLowFireRateThreshold ?? 0);
        impactStatusExtraProcLowFireRateMultiplier = Math.max(impactStatusExtraProcLowFireRateMultiplier, e.impactStatusExtraProcLowFireRateMultiplier || 1);
        critAppliesSlashChance += e.critAppliesSlashChance ?? 0;
        aoeElementalStatusSpreadChance = Math.max(aoeElementalStatusSpreadChance, e.aoeElementalStatusSpreadChance ?? 0);
        aoeElementalStatusSpreadRadius = Math.max(aoeElementalStatusSpreadRadius, e.aoeElementalStatusSpreadRadius ?? 0);
        directDamagePerStatusBonus += e.directDamagePerStatusBonus ?? 0;
        conditionOverloadDamagePerStatusBonus += e.conditionOverloadDamagePerStatusBonus ?? 0;
        statusDamageBonus += e.statusDamageBonus ?? 0;
        targetStatusDamageVulnerabilityBonus += e.targetStatusDamageVulnerabilityBonus ?? 0;
        const sourceConditionals = e.conditionalEffects;
        if (sourceConditionals) {
            for (let sourceEffectIndex = 0; sourceEffectIndex < sourceConditionals.length; sourceEffectIndex++) {
                conditionalEffects.push({
                    effect: sourceConditionals[sourceEffectIndex],
                    sourceModIndex: index,
                    sourceEffectIndex,
                });
            }
        }

        if (targetFactionKey && e.targetFaction && e.targetFaction.toLowerCase() === targetFactionKey) {
            factionDamageBonus += e.factionDamageBonus ?? 0;
        }

        const elementOrder = index * 1000;
        const heatBonus = e.heatBonus ?? 0;
        const coldBonus = e.coldBonus ?? 0;
        const electricityBonus = e.electricityBonus ?? 0;
        const toxinBonus = e.toxinBonus ?? 0;
        const elementTypes = getNormalizedPrimaryElementOrder(e.primaryElementOrder);
        for (let elementIndex = 0; elementIndex < elementTypes.length; elementIndex++) {
            const type = elementTypes[elementIndex];
            const value = type === "heat"
                ? heatBonus
                : type === "cold"
                    ? coldBonus
                    : type === "electricity"
                        ? electricityBonus
                        : type === "toxin"
                            ? toxinBonus
                            : 0;
            if (value > 0) {
                orderedPrimaryElementBonuses.push({ type, value, order: elementOrder + elementIndex });
            }
        }

        directBonusBreakdown.blast += e.blastBonus ?? 0;
        directBonusBreakdown.gas += e.gasBonus ?? 0;
        directBonusBreakdown.magnetic += e.magneticBonus ?? 0;
        directBonusBreakdown.radiation += e.radiationBonus ?? 0;
        directBonusBreakdown.viral += e.viralBonus ?? 0;
        directBonusBreakdown.corrosive += e.corrosiveBonus ?? 0;
        directBonusBreakdown.void += e.voidBonus ?? 0;
        directBonusBreakdown.tau += e.tauBonus ?? 0;
        directBonusBreakdown.true += e.trueBonus ?? 0;
    }

    const multishotLocked = weapon.selectedAttackMultishotLocked === true || multishotModLocked;
    if (multishotLocked) {
        // A weapon attack row or an equipped mod can make Multishot immutable.
        // Ignore static modifiers before estimating conditional trigger rates.
        multishotBonus = 0;
        multishotDamageBonus = 0;
    }

    const strainFeverDamageBonus = weapon.category === "Companion" && weapon.tags.includes("HELMINTH_WEAPON")
        ? strainFeverDamagePerCyst * strainInfectionCystsAtImpact
        : 0;
    damageBonus += strainFeverDamageBonus;

    const dreadfulKillshotBonus = weapon.name === "Basmu"
        ? dreadfulKillshotBonusFromCurrentHealth(
            dreadfulKillshotDamageAndStatusPer75Health,
            dreadfulKillshotCurrentHealth,
        )
        : 0;
    damageBonus += dreadfulKillshotBonus;
    statusChanceBonus += dreadfulKillshotBonus;

    const externalGladiatorSetModCount = Number.isFinite(conditionalState.externalGladiatorSetModCount)
        ? Math.max(0, Math.min(3, Math.floor(conditionalState.externalGladiatorSetModCount ?? 0)))
        : 0;
    const totalGladiatorSetModCount = Math.min(6, gladiatorSetModCount + externalGladiatorSetModCount);
    const gladiatorCritChancePerComboTier = usesMeleeDamageModel(weapon.category)
        ? totalGladiatorSetModCount * 0.1
        : 0;
    comboCritChanceBonus += gladiatorCritChancePerComboTier;
    const externalNiraSetModCount = Number.isFinite(conditionalState.externalNiraSetModCount)
        ? Math.max(0, Math.min(2, Math.floor(conditionalState.externalNiraSetModCount ?? 0)))
        : 0;
    const totalNiraSetModCount = weapon.category === "Melee"
        ? Math.min(3, niraSetModCount + externalNiraSetModCount)
        : 0;
    const niraSetSlamDamageBonus = weapon.category === "Melee" && weapon.selectedAttackUsesSlamDamageBonus === true
        ? totalNiraSetModCount * 1.5
        : 0;
    slamAttackDamageBonus += niraSetSlamDamageBonus;
    const selectedAreaDamageStatusChanceBonus = weapon.selectedAttackIsAreaDamage === true
        ? areaDamageStatusChanceBonus
        : 0;
    const baseFireRateBonus = usesMeleeDamageModel(weapon.category)
        ? attackSpeedBonus
        : fireRateLocked ? 0 : fireRateBonus;
    const baselineReloadTime = ignoresReloadAndMagazine
        ? weapon.reloadTime
        : weapon.reloadTime / (1 + reloadSpeedBonus);
    const includeBowReload = !ignoresReloadAndMagazine;
    const baselineRawFireRate = effectiveFireRate(
        weapon,
        baseFireRateBonus,
        weapon.ammoCostPerShot,
        baselineReloadTime,
        includeBowReload,
        chargeRateBonus,
    );
    const baselineMagazineSize = moddedMagazineSize(
        weapon.magazineSize,
        magazineBonus,
        magazineCapacityFlatBonus,
    );
    const baselineMultishot = multishotLocked
        ? weapon.multishot
        : weapon.multishot * Math.max(0, 1 + multishotBonus);
    conditionalTriggerContext.weakPointHitRatePerSecond = conditionalTriggerContext.headIsWeakPoint && canHeadshot
        ? baselineRawFireRate * baselineMultishot * (conditionalTriggerContext.headshotHitRate ?? 0)
        : 0;
    let qualifyingHitGroupProbability = 0;
    let qualifyingHitRatePerSecond = 0;
    if (
        (conditionalState.mode === "realistic" || options.includeTimedConditionalHitStackDetails === true) &&
        conditionalEffects.some(({ effect }) => effect.trigger === "onNonCriticalNoStatusHit")
    ) {
        let eligibilityCritChanceBonus = 0;
        let eligibilityFinalCritChanceBonus = 0;
        let eligibilityStatusChanceBonus = 0;
        let eligibilityFinalStatusChanceBonus = 0;
        let eligibilityMultishotBonus = 0;
        let eligibilityFireRateBonus = 0;
        let eligibilityChargeRateBonus = 0;
        let eligibilityAttackSpeedBonus = 0;
        let eligibilityReloadSpeedBonus = 0;
        let eligibilityDamageBonus = damageBonus;
        const eligibilityConditionalElements: Array<{ type: DamageKey; value: number; order: number }> = [];
        const eligibilityConditionalDirectBreakdown = emptyBreakdown();
        const comboTiersForTrigger = conditionalState.mode === "initial"
            ? 0
            : Math.max(0, (conditionalState.meleeComboMultiplier ?? 1) - 1);
        for (const { effect: conditional, sourceModIndex, sourceEffectIndex } of conditionalEffects) {
            if (conditional.trigger === "onNonCriticalNoStatusHit") continue;
            const factor =
                estimateConditionalUptime(conditional, baselineRawFireRate, baselineMagazineSize, conditionalState, conditionalTriggerContext) *
                estimateConditionalStackFactor(conditional, baselineRawFireRate, baselineMagazineSize, conditionalState, conditionalTriggerContext);
            eligibilityDamageBonus += (conditional.stats.damageBonus ?? 0) * factor;
            eligibilityCritChanceBonus += (
                (conditional.stats.critChanceBonus ?? 0) +
                (weapon.selectedAttackUsesHeavyAttackCritChance === true
                    ? conditional.stats.heavyAttackCritChanceBonus ?? 0
                    : 0)
            ) * factor;
            eligibilityFinalCritChanceBonus += (conditional.stats.finalCritChanceBonus ?? 0) * factor;
            eligibilityStatusChanceBonus += (conditional.stats.statusChanceBonus ?? 0) * factor;
            eligibilityFinalStatusChanceBonus += (conditional.stats.finalStatusChanceBonus ?? 0) * factor;
            eligibilityMultishotBonus += (conditional.stats.multishotBonus ?? 0) * factor;
            eligibilityFireRateBonus += (conditional.stats.fireRateBonus ?? 0) * factor;
            eligibilityChargeRateBonus += (conditional.stats.chargeRateBonus ?? 0) * factor;
            eligibilityAttackSpeedBonus += (conditional.stats.attackSpeedBonus ?? 0) * factor;
            eligibilityReloadSpeedBonus += (conditional.stats.reloadSpeedBonus ?? 0) * factor;
            eligibilityConditionalDirectBreakdown.blast += (conditional.stats.blastBonus ?? 0) * factor;
            eligibilityConditionalDirectBreakdown.gas += (conditional.stats.gasBonus ?? 0) * factor;
            eligibilityConditionalDirectBreakdown.magnetic += (conditional.stats.magneticBonus ?? 0) * factor;
            eligibilityConditionalDirectBreakdown.radiation += (conditional.stats.radiationBonus ?? 0) * factor;
            eligibilityConditionalDirectBreakdown.viral += (conditional.stats.viralBonus ?? 0) * factor;
            eligibilityConditionalDirectBreakdown.corrosive += (conditional.stats.corrosiveBonus ?? 0) * factor;
            eligibilityConditionalDirectBreakdown.void += (conditional.stats.voidBonus ?? 0) * factor;
            eligibilityConditionalDirectBreakdown.tau += (conditional.stats.tauBonus ?? 0) * factor;
            eligibilityConditionalDirectBreakdown.true += (conditional.stats.trueBonus ?? 0) * factor;
            const elementOrder = (sourceModIndex * 1000) + 100 + (sourceEffectIndex * 4);
            const conditionalHeat = conditional.stats.heatBonus ?? 0;
            const conditionalCold = conditional.stats.coldBonus ?? 0;
            const conditionalElectricity = conditional.stats.electricityBonus ?? 0;
            const conditionalToxin = conditional.stats.toxinBonus ?? 0;
            if (conditionalHeat > 0) eligibilityConditionalElements.push({ type: "heat", value: conditionalHeat * factor, order: elementOrder });
            if (conditionalCold > 0) eligibilityConditionalElements.push({ type: "cold", value: conditionalCold * factor, order: elementOrder + 1 });
            if (conditionalElectricity > 0) eligibilityConditionalElements.push({ type: "electricity", value: conditionalElectricity * factor, order: elementOrder + 2 });
            if (conditionalToxin > 0) eligibilityConditionalElements.push({ type: "toxin", value: conditionalToxin * factor, order: elementOrder + 3 });
        }
        const eligibilityCritChance = weapon.critChance * (
            1 + critChanceBonus + comboCritChanceBonus * comboTiersForTrigger + eligibilityCritChanceBonus
        ) + finalCritChanceBonus + eligibilityFinalCritChanceBonus;
        const eligibilityStatusChanceBeforeImmunity = weapon.statusChance * (
            1 + statusChanceBonus + selectedAreaDamageStatusChanceBonus +
                comboStatusChanceBonus * comboTiersForTrigger + eligibilityStatusChanceBonus
        ) + finalStatusChanceBonus + eligibilityFinalStatusChanceBonus;
        const eligibilityStatusChanceWithFlux = eligibilityStatusChanceBeforeImmunity * fluxOverdriveStatusChanceMultiplier;
        const eligibilityMultishot = weapon.multishot * (1 + (multishotLocked
            ? 0
            : multishotBonus + eligibilityMultishotBonus));
        const eligibilityBaseDamageMultiplier = Math.max(0, 1 + eligibilityDamageBonus);
        const eligibilityTotalBase = totalDamageOf(weapon.damage) * eligibilityBaseDamageMultiplier;
        const eligibilityElementEntries = [...orderedPrimaryElementBonuses, ...eligibilityConditionalElements]
            .filter((entry) => entry.value > 0 && eligibilityTotalBase > 0);
        const eligibilityLastElementOrder = eligibilityElementEntries.reduce(
            (latest, entry) => Math.max(latest, entry.order),
            -1,
        );
        const eligibilityInnateElements = PRIMARY_ELEMENTS.flatMap((type, index) =>
            weapon.damage[type] > 0 && eligibilityBaseDamageMultiplier > 0
                ? [{ type, value: 1, order: eligibilityLastElementOrder + 1 + index }]
                : [],
        );
        const eligibilityCombinedElements = combineElementQueue([
            ...eligibilityElementEntries.map((entry) => ({ ...entry, value: 1 })),
            ...eligibilityInnateElements,
        ]);
        const hasUnimmuneStatusDamageType = STATUS_DAMAGE_TYPES.some((type) => {
            if (statusImmuneTypes.has(type)) return false;
            if (PRIMARY_ELEMENTS.includes(type)) return eligibilityCombinedElements[type] > 0;
            return (weapon.damage[type] > 0 && eligibilityBaseDamageMultiplier > 0) ||
                (directBonusBreakdown[type] > 0 && eligibilityTotalBase > 0) ||
                (eligibilityConditionalDirectBreakdown[type] > 0 && eligibilityTotalBase > 0);
        });
        const hasUnimmuneForcedStatus = Object.entries(weapon.forcedProcs ?? {}).some(([type, count]) =>
            count > 0 && !statusImmuneTypes.has(type as StatusDamageType),
        );
        const eligibilityStatusChance = hasUnimmuneForcedStatus
            ? 1
            : hasUnimmuneStatusDamageType
                ? eligibilityStatusChanceWithFlux
                : 0;
        qualifyingHitGroupProbability = estimateNonCriticalNoStatusHitGroupProbability(
            eligibilityCritChance,
            eligibilityStatusChance,
            eligibilityMultishot,
        );
        const eligibilityRateBonus = usesMeleeDamageModel(weapon.category)
            ? attackSpeedBonus + eligibilityAttackSpeedBonus
            : fireRateLocked ? 0 : fireRateBonus + eligibilityFireRateBonus;
        const eligibilityReloadTime = ignoresReloadAndMagazine
            ? weapon.reloadTime
            : baselineReloadTime / (1 + eligibilityReloadSpeedBonus);
        qualifyingHitRatePerSecond = effectiveFireRate(
            weapon,
            eligibilityRateBonus,
            weapon.ammoCostPerShot,
            eligibilityReloadTime,
            includeBowReload,
            chargeRateBonus + eligibilityChargeRateBonus,
        ) * qualifyingHitGroupProbability;
    }
    let conditionalDamageBonus = 0;
    let conditionalCritChanceBonus = 0;
    let conditionalFinalCritChanceBonus = 0;
    let conditionalCritMultBonus = 0;
    let conditionalFinalCritMultiplierBonus = 0;
    let conditionalHeadshotMultiplierBonus = 0;
    let conditionalBodyshotDamageBonus = 0;
    let conditionalWeakPointDamageBonus = 0;
    let conditionalWeakPointCritChanceBonus = 0;
    let conditionalStatusChanceBonus = 0;
    let conditionalFinalStatusChanceBonus = 0;
    let conditionalStatusDamageBonus = 0;
    let conditionalMultishotBonus = 0;
    let conditionalMultishotDamageBonus = 0;
    let conditionalFireRateBonus = 0;
    let conditionalChargeRateBonus = 0;
    let conditionalAttackSpeedBonus = 0;
    let conditionalReloadSpeedBonus = 0;
    let conditionalAmmoEfficiencyBonus = 0;
    let conditionalDirectDamagePerStatusBonus = 0;
    let conditionalInitialComboBonus = 0;
    const timedConditionalDamageStacks: TimedConditionalDamageStack[] = [];
    const conditionalDirectBonusBreakdown = emptyBreakdown();
    for (const { effect: conditional, sourceModIndex, sourceEffectIndex } of conditionalEffects) {
        const isTimedHitStack = conditional.trigger === "onNonCriticalNoStatusHit";
        const isExplicitTargetStatusCondition = conditional.trigger === "whileTargetHasStatus";
        const isStaticDistanceCondition = conditional.trigger === "whileNoEnemyWithinRange";
        if (
            conditionalState.mode === "initial" &&
            !isTimedHitStack &&
            !isExplicitTargetStatusCondition &&
            !isStaticDistanceCondition
        ) continue;
        const triggerUptime = isTimedHitStack && conditional.requiresAiming
            ? AIMING_UPTIME_ASSUMPTION
            : 1;
        const conditionalQualifyingGroupProbability = Math.max(
            0,
            Math.min(1, qualifyingHitGroupProbability * triggerUptime),
        );
        const factor =
            estimateConditionalUptime(conditional, baselineRawFireRate, baselineMagazineSize, conditionalState, conditionalTriggerContext) *
            estimateConditionalStackFactor(
                conditional,
                baselineRawFireRate,
                baselineMagazineSize,
                conditionalState,
                conditional.trigger === "onNonCriticalNoStatusHit"
                    ? {
                        ...conditionalTriggerContext,
                        qualifyingHitGroupProbability: conditionalQualifyingGroupProbability,
                        qualifyingHitRatePerSecond: qualifyingHitRatePerSecond * triggerUptime,
                    }
                    : conditionalTriggerContext,
            );
        if (isTimedHitStack && (conditional.stats.damageBonus ?? 0) !== 0) {
            const maxStacks = Math.max(0, Math.floor(conditional.maxStacks ?? 1));
            const initialStacks = conditionalState.mode === "fullyStacked"
                ? maxStacks
                : conditionalState.mode === "custom"
                    ? Math.max(0, Math.min(maxStacks, conditionalState.externalStacks ?? 0))
                    : 0;
            timedConditionalDamageStacks.push({
                trigger: "onNonCriticalNoStatusHit",
                durationSeconds: conditional.durationSeconds,
                maxStacks,
                damageBonusPerStack: conditional.stats.damageBonus ?? 0,
                qualifyingHitGroupProbability: conditionalQualifyingGroupProbability,
                initialStacks,
                steadyStateStacks: estimateConditionalStackFactor(
                    conditional,
                    baselineRawFireRate,
                    baselineMagazineSize,
                    conditionalState,
                    { qualifyingHitGroupProbability: conditionalQualifyingGroupProbability },
                ),
            });
        }
        conditionalDamageBonus += (conditional.stats.damageBonus ?? 0) * factor;
        conditionalCritChanceBonus += (
            (conditional.stats.critChanceBonus ?? 0) +
            (weapon.selectedAttackUsesHeavyAttackCritChance === true
                ? conditional.stats.heavyAttackCritChanceBonus ?? 0
                : 0)
        ) * factor;
        conditionalFinalCritChanceBonus += (conditional.stats.finalCritChanceBonus ?? 0) * factor;
        conditionalCritMultBonus += (conditional.stats.critMultBonus ?? 0) * factor;
        conditionalFinalCritMultiplierBonus += (conditional.stats.finalCritMultiplierBonus ?? 0) * factor;
        conditionalHeadshotMultiplierBonus += (conditional.stats.headshotMultiplierBonus ?? 0) * factor;
        conditionalBodyshotDamageBonus += (conditional.stats.bodyshotDamageBonus ?? 0) * factor;
        conditionalWeakPointDamageBonus += (conditional.stats.weakPointDamageBonus ?? 0) * factor;
        conditionalWeakPointCritChanceBonus += (conditional.stats.weakPointCritChanceBonus ?? 0) * factor;
        conditionalStatusChanceBonus += (conditional.stats.statusChanceBonus ?? 0) * factor;
        conditionalFinalStatusChanceBonus += (conditional.stats.finalStatusChanceBonus ?? 0) * factor;
        conditionalStatusDamageBonus += (conditional.stats.statusDamageBonus ?? 0) * factor;
        conditionalMultishotBonus += (conditional.stats.multishotBonus ?? 0) * factor;
        conditionalMultishotDamageBonus += (conditional.stats.multishotDamageBonus ?? 0) * factor;
        conditionalFireRateBonus += (conditional.stats.fireRateBonus ?? 0) * factor;
        conditionalChargeRateBonus += (conditional.stats.chargeRateBonus ?? 0) * factor;
        conditionalAttackSpeedBonus += (conditional.stats.attackSpeedBonus ?? 0) * factor;
        if (supportsAmmoEfficiency) {
            conditionalAmmoEfficiencyBonus += (conditional.stats.ammoEfficiencyBonus ?? 0) * factor;
        }
        conditionalDirectDamagePerStatusBonus += (conditional.stats.directDamagePerStatusBonus ?? 0) * factor;
        conditionalInitialComboBonus += (conditional.stats.initialComboBonus ?? 0) * factor;
        if (!ignoresReloadAndMagazine) {
            conditionalReloadSpeedBonus += (conditional.stats.reloadSpeedBonus ?? 0) * factor;
        }
        conditionalDirectBonusBreakdown.blast += (conditional.stats.blastBonus ?? 0) * factor;
        conditionalDirectBonusBreakdown.gas += (conditional.stats.gasBonus ?? 0) * factor;
        conditionalDirectBonusBreakdown.magnetic += (conditional.stats.magneticBonus ?? 0) * factor;
        conditionalDirectBonusBreakdown.radiation += (conditional.stats.radiationBonus ?? 0) * factor;
        conditionalDirectBonusBreakdown.viral += (conditional.stats.viralBonus ?? 0) * factor;
        conditionalDirectBonusBreakdown.corrosive += (conditional.stats.corrosiveBonus ?? 0) * factor;
        conditionalDirectBonusBreakdown.void += (conditional.stats.voidBonus ?? 0) * factor;
        conditionalDirectBonusBreakdown.tau += (conditional.stats.tauBonus ?? 0) * factor;
        conditionalDirectBonusBreakdown.true += (conditional.stats.trueBonus ?? 0) * factor;
        const conditionalElementOrder = (sourceModIndex * 1000) + 100 + (sourceEffectIndex * 4);
        const conditionalHeat = conditional.stats.heatBonus ?? 0;
        const conditionalCold = conditional.stats.coldBonus ?? 0;
        const conditionalElectricity = conditional.stats.electricityBonus ?? 0;
        const conditionalToxin = conditional.stats.toxinBonus ?? 0;
        if (conditionalHeat > 0) conditionalPrimaryElementBonuses.push({ type: "heat", value: conditionalHeat * factor, order: conditionalElementOrder });
        if (conditionalCold > 0) conditionalPrimaryElementBonuses.push({ type: "cold", value: conditionalCold * factor, order: conditionalElementOrder + 1 });
        if (conditionalElectricity > 0) conditionalPrimaryElementBonuses.push({ type: "electricity", value: conditionalElectricity * factor, order: conditionalElementOrder + 2 });
        if (conditionalToxin > 0) conditionalPrimaryElementBonuses.push({ type: "toxin", value: conditionalToxin * factor, order: conditionalElementOrder + 3 });
    }

    damageBonus += conditionalDamageBonus;
    const isSpontaneousSingularityImpact = weapon.selectedAttackUsesSpontaneousSingularityImpact === true;
    const spontaneousSingularityDamageBonus = isSpontaneousSingularityImpact
        ? getMaximumEffectNumber(mods, "spontaneousSingularityDamageBonus")
        : 0;
    const spontaneousSingularityChance = isSpontaneousSingularityImpact && spontaneousSingularityDamageBonus > 0
        ? Math.max(0, Math.min(1, getMaximumEffectNumber(mods, "spontaneousSingularityChance")))
        : 0;
    const spontaneousSingularityExpectedExplosionShare = isSpontaneousSingularityImpact
        ? spontaneousSingularityDamageBonus > 0 ? 1 - spontaneousSingularityChance : 0
        : 0;
    if (isSpontaneousSingularityImpact && spontaneousSingularityDamageBonus > 0) {
        // Treat the Wiki's Bonus Damage as additive with ordinary weapon Damage
        // mods. The rank's singularity roll replaces the explosion, so scale
        // expected damage/procs by only the non-singularity branch.
        damageBonus += spontaneousSingularityDamageBonus;
    }
    critChanceBonus += conditionalCritChanceBonus;
    finalCritChanceBonus += conditionalFinalCritChanceBonus;
    critMultBonus += conditionalCritMultBonus;
    finalCritMultiplierBonus += conditionalFinalCritMultiplierBonus;
    headshotMultiplierBonus += conditionalHeadshotMultiplierBonus;
    bodyshotDamageBonus += conditionalBodyshotDamageBonus;
    weakPointDamageBonus += conditionalWeakPointDamageBonus;
    weakPointCritChanceBonus += conditionalWeakPointCritChanceBonus;
    statusChanceBonus += conditionalStatusChanceBonus;
    finalStatusChanceBonus += conditionalFinalStatusChanceBonus;
    multishotBonus += conditionalMultishotBonus;
    multishotDamageBonus += conditionalMultishotDamageBonus;
    if (multishotLocked) {
        // Some weapon rows and mods fix the projectile count. Do not let
        // ordinary or conditional Multishot change hit count or extra-projectile damage.
        multishotBonus = 0;
        multishotDamageBonus = 0;
    }
    fireRateBonus += conditionalFireRateBonus;
    chargeRateBonus += conditionalChargeRateBonus;
    attackSpeedBonus += conditionalAttackSpeedBonus;
    reloadSpeedBonus += conditionalReloadSpeedBonus;
    ammoEfficiencyBonus = Math.min(0.75, ammoEfficiencyBonus + conditionalAmmoEfficiencyBonus);
    directDamagePerStatusBonus += conditionalDirectDamagePerStatusBonus;
    // The Wiki defines Galvanized Aptitude/Savvy/Shot as direct-hit bonuses.
    // Keep source-marked AoE attack rows from applying them in either the
    // steady score or the finite encounter inputs derived from these stats.
    if (
        weapon.selectedAttackIsAreaDamage === true &&
        weapon.selectedAttackAppliesToAttachedTarget !== true
    ) directDamagePerStatusBonus = 0;
    statusDamageBonus += conditionalStatusDamageBonus;
    const statusDamageMultiplier = 1 + statusDamageBonus;

    const projectedMultishot = weapon.multishot * (1 + multishotBonus);
    const expectedHitsPerMag = baselineMagazineSize * projectedMultishot * HIT_RATE_ASSUMPTION;
    if (perHitCritChanceBonus > 0) {
        critChanceBonus += perHitCritChanceBonus * Math.max(0, expectedHitsPerMag - 1) / 2;
    }
    if (nextMagazineMaxStacks > 0) {
        const nextMagStacks = Math.min(nextMagazineMaxStacks, baselineMagazineSize * projectedMultishot * HIT_RATE_ASSUMPTION);
        statusChanceBonus += nextMagazineStatusChancePerShot * nextMagStacks * 0.5;
        if (!multishotLocked) {
            multishotBonus += nextMagazineMultishotPerShot * nextMagStacks * 0.5;
        }
    }

    const baseDamageMultiplier = 1 + damageBonus;
    const chargeDamageBaseAmmoCost = weapon.selectedAttackChargeDamageBaseAmmoCost;
    const chargeAmmoPerShot = chargeDamageBaseAmmoCost !== undefined
        ? Math.min(
            Math.max(
                chargeDamageBaseAmmoCost,
                moddedMagazineSize(weapon.magazineSize, magazineBonus, magazineCapacityFlatBonus),
            ),
            Math.max(
                chargeDamageBaseAmmoCost,
                Math.round(Number.isFinite(conditionalState.phantasmaChargeAmmo)
                    ? conditionalState.phantasmaChargeAmmo ?? chargeDamageBaseAmmoCost
                    : weapon.ammoCostPerShot ?? chargeDamageBaseAmmoCost),
            ),
        )
        : Math.max(0.0001, weapon.ammoCostPerShot ?? 1);
    const chargeDamageScale = chargeDamageBaseAmmoCost !== undefined
        ? chargeAmmoPerShot / Math.max(0.0001, chargeDamageBaseAmmoCost)
        : 1;
    const isBattacorAltFireAttack = weapon.name === "Battacor" &&
        (weapon.selectedAttackName === "Secondary Fire" || weapon.selectedAttackName === "Secondary Fire AoE");
    const battacorAltFireChargeMultiplier = isBattacorAltFireAttack ? battacorAltFireChargeCount : 1;
    const baseDamageScale = chargeDamageScale * battacorAltFireChargeMultiplier;
    const weaponBaseDamage = emptyBreakdown();
    for (let i = 0; i < DAMAGE_KEYS.length; i++) {
        const key = DAMAGE_KEYS[i]!;
        weaponBaseDamage[key] = weapon.damage[key] * baseDamageScale;
    }
    if (isSpontaneousSingularityImpact) {
        for (const key of DAMAGE_KEYS) {
            weaponBaseDamage[key] *= spontaneousSingularityExpectedExplosionShare;
        }
    }
    const napalmGrenadesDamageConversion = mods.some((effect) => effect?.napalmGrenadesDamageConversion === true);
    const pentaProfile = ["Penta", "Carmine Penta", "Secura Penta"].includes(weapon.name);
    const selectedPentaSequenceEvent = ["grenade impact", "grenade detonation"].includes(
        weapon.selectedAttackName?.trim().toLowerCase() ?? "",
    );
    if (napalmGrenadesDamageConversion && pentaProfile && selectedPentaSequenceEvent) {
        // Napalm Grenades' Wiki example converts Secura Penta's 375 total
        // base damage into two 325 Heat events. Apply that same ~73% total
        // increase and even split to each Penta profile's linked event pair.
        // The separate direct-hit proc and entry-based fire patch are disclosed
        // as unmodeled and keep this mod out of Auto Optimize.
        const pentaSequenceBaseDamage = weapon.attacks
            .filter((attack) => ["grenade impact", "grenade detonation"].includes(attack.name.trim().toLowerCase()))
            .reduce((sum, attack) => sum + DAMAGE_KEYS.reduce((attackSum, key) => attackSum + attack.damage[key], 0), 0);
        if (pentaSequenceBaseDamage > 0) {
            const heatDamagePerEvent = pentaSequenceBaseDamage * (650 / 375) / 2 * chargeDamageScale * battacorAltFireChargeMultiplier;
            for (const key of DAMAGE_KEYS) weaponBaseDamage[key] = 0;
            weaponBaseDamage.heat = heatDamagePerEvent;
        }
    }
    if (physicalDamageConversion) {
        const basePhysicalDamage = weaponBaseDamage.impact + weaponBaseDamage.puncture + weaponBaseDamage.slash;
        weaponBaseDamage.impact = 0;
        weaponBaseDamage.puncture = 0;
        weaponBaseDamage.slash = 0;
        weaponBaseDamage[physicalDamageConversion] = basePhysicalDamage;
    }
    if (elementalDamageConversion) {
        const basePrimaryElementalDamage = PRIMARY_ELEMENTS.reduce((sum, type) => sum + weaponBaseDamage[type], 0);
        for (const type of PRIMARY_ELEMENTS) weaponBaseDamage[type] = 0;
        weaponBaseDamage[elementalDamageConversion] = basePrimaryElementalDamage;
    }
    const baseDamageTotal = Math.max(0, totalDamageOf(weaponBaseDamage));
    let totalBase = Math.max(0, baseDamageTotal * baseDamageMultiplier);

    const rawBreakdown = emptyBreakdown();
    rawBreakdown.impact = weaponBaseDamage.impact * baseDamageMultiplier * (1 + impactBonus);
    rawBreakdown.puncture = weaponBaseDamage.puncture * baseDamageMultiplier * (1 + punctureBonus);
    rawBreakdown.slash = weaponBaseDamage.slash * baseDamageMultiplier * (1 + slashBonus);

    const moddedElementEntries = [...orderedPrimaryElementBonuses, ...conditionalPrimaryElementBonuses].map((entry) =>
        elementalDamageConversion ? { ...entry, type: elementalDamageConversion } : entry,
    );
    const lastModdedElementOrder = moddedElementEntries.reduce(
        (latest, entry) => Math.max(latest, entry.order),
        -1,
    );
    const innateElementOrder = lastModdedElementOrder + 1;
    const innateQueue: Array<{ type: DamageKey; value: number; order: number }> = [];
    PRIMARY_ELEMENTS.forEach((type, idx) => {
        const baseValue = weaponBaseDamage[type];
        if (baseValue > 0) innateQueue.push({ type, value: baseValue * baseDamageMultiplier, order: innateElementOrder + idx });
    });

    const moddedElementQueue = moddedElementEntries.map(entry => ({
        ...entry,
        value: totalBase * entry.value,
    }));
    const combinedPrimaries = combineElementQueue([...moddedElementQueue, ...innateQueue]);
    for (const key of DAMAGE_KEYS) rawBreakdown[key] += combinedPrimaries[key];

    const sentientIncisionDamageType = weapon.category === "Melee" && weapon.selectedAttackUsesSlamDamageBonus !== true
        ? getSentientIncisionDamageType(targetFaction, options.targetHasOverguard === true)
        : null;
    const activeSentientIncisionDamageBonus = sentientIncisionDamageType
        ? sentientIncisionDamageBonus
        : 0;
    if (sentientIncisionDamageType && activeSentientIncisionDamageBonus > 0) {
        // This adaptive element is source-listed as non-combining and does not
        // scale its matching status DoT. Add it after elemental combination,
        // without changing totalBase (the Damage 3.0 DoT seed scale).
        rawBreakdown[sentientIncisionDamageType] += totalBase * activeSentientIncisionDamageBonus;
    }

    rawBreakdown.blast += weaponBaseDamage.blast * baseDamageMultiplier;
    rawBreakdown.radiation += weaponBaseDamage.radiation * baseDamageMultiplier;
    rawBreakdown.gas += weaponBaseDamage.gas * baseDamageMultiplier;
    rawBreakdown.magnetic += weaponBaseDamage.magnetic * baseDamageMultiplier;
    rawBreakdown.viral += weaponBaseDamage.viral * baseDamageMultiplier;
    rawBreakdown.corrosive += weaponBaseDamage.corrosive * baseDamageMultiplier;
    rawBreakdown.void += weaponBaseDamage.void * baseDamageMultiplier;
    rawBreakdown.tau += weaponBaseDamage.tau * baseDamageMultiplier;
    rawBreakdown.true += weaponBaseDamage.true * baseDamageMultiplier;

    for (const key of ["blast", "gas", "magnetic", "radiation", "viral", "corrosive", "void", "tau", "true"] as const) {
        rawBreakdown[key] += totalBase * (directBonusBreakdown[key] + conditionalDirectBonusBreakdown[key]);
    }

    const slamAttackDamageMultiplier = Math.max(0, 1 + slamAttackDamageBonus);
    if (slamAttackDamageMultiplier !== 1) {
        // Slam Damage is a separate multiplicative category that scales the
        // selected catalog slam hit, including its status seed and quantization scale.
        for (const key of DAMAGE_KEYS) rawBreakdown[key] *= slamAttackDamageMultiplier;
        totalBase *= slamAttackDamageMultiplier;
    }

    const initialComboCount = usesMeleeDamageModel(weapon.category)
        ? getMeleeInnateInitialComboPoints(weapon) +
            mods.reduce((sum, effect) => sum + (effect?.initialComboBonus ?? 0), 0) +
            conditionalInitialComboBonus
        : 0;
    const initialComboMultiplier = getInitialMeleeComboMultiplier(weapon, initialComboCount);
    const requestedComboMultiplier = Number.isFinite(conditionalState.meleeComboMultiplier)
        ? clampMeleeComboMultiplier(weapon, conditionalState.meleeComboMultiplier ?? 1)
        : 1;
    const timelineComboPoints = Number.isFinite(conditionalState.meleeComboPointsAtImpact)
        ? Math.max(0, conditionalState.meleeComboPointsAtImpact ?? 0)
        : null;
    const timelineComboMultiplier = timelineComboPoints === null
        ? null
        : getInitialMeleeComboMultiplier(weapon, timelineComboPoints);
    const meleeComboMultiplier = usesMeleeDamageModel(weapon.category)
        ? timelineComboMultiplier ?? (conditionalState.mode === "initial"
            ? initialComboMultiplier
            : Math.max(initialComboMultiplier, requestedComboMultiplier))
        : 1;
    const heavyAttackEfficiency = usesMeleeDamageModel(weapon.category)
        ? Math.max(0, Math.min(0.9, mods.reduce((sum, effect) => sum + (effect?.heavyAttackEfficiencyBonus ?? 0), 0)))
        : 0;
    const meleeComboPointsBeforeHeavyAttack = usesMeleeDamageModel(weapon.category)
        ? timelineComboPoints !== null
            ? timelineComboPoints
            : initialComboMultiplier >= requestedComboMultiplier
            ? initialComboCount
            : getMeleeComboPointsAtTier(weapon, meleeComboMultiplier)
        : 0;
    const meleeComboPointsAfterHeavyAttack = getHeavyAttackRetainedComboPoints(
        meleeComboPointsBeforeHeavyAttack,
        heavyAttackEfficiency,
    );
    const meleeComboMultiplierAfterHeavyAttack = usesMeleeDamageModel(weapon.category)
        ? getInitialMeleeComboMultiplier(weapon, meleeComboPointsAfterHeavyAttack)
        : 1;
    const meleeAttackComboDamageMultiplier = weapon.selectedAttackUsesMeleeComboMultiplier === true
        ? meleeComboMultiplier
        : 1;
    const comboCritChancePerTier = usesMeleeDamageModel(weapon.category)
        ? weapon.critChance * comboCritChanceBonus
        : 0;
    if (meleeAttackComboDamageMultiplier !== 1) {
        // Named heavy-attack rows already contain the weapon-class heavy attack
        // multiplier. The active combo tier is a further multiplier after the
        // attack's Damage 3.0 composition, so scale channels and their base
        // quantization scale without changing status weights.
        for (const key of DAMAGE_KEYS) rawBreakdown[key] *= meleeAttackComboDamageMultiplier;
        totalBase *= meleeAttackComboDamageMultiplier;
    }

    if (attackDamageFalloffMultiplier !== 1) {
        // Apply the attack's distance multiplier to direct damage and the seeds
        // derived from the hit. This bounded model does not yet reproduce the
        // Wiki-listed Condition Overload/Galvanized falloff exception.
        for (const key of DAMAGE_KEYS) rawBreakdown[key] *= attackDamageFalloffMultiplier;
        totalBase *= attackDamageFalloffMultiplier;
    }

    const projectileCount = weapon.multishot * (1 + multishotBonus);
    const overpressuredSpreadSnapshot = weapon.name.toLowerCase() === "efv-5 jupiter" &&
        weapon.selectedAttackName === "Buckshot" &&
        weapon.selectedAttackPelletSpreadCone
        ? normalizeOverpressuredRoundsSpreadSnapshot(
            conditionalState.overpressuredRoundsSpreadMinimumDegrees,
            conditionalState.overpressuredRoundsSpreadMaximumDegrees,
        )
        : null;
    const pelletSpreadCone = overpressuredSpreadSnapshot && weapon.selectedAttackPelletSpreadCone
        ? { ...weapon.selectedAttackPelletSpreadCone, ...overpressuredSpreadSnapshot }
        : weapon.selectedAttackPelletSpreadCone;
    const pelletHitEstimate = estimatePelletHits(
        pelletSpreadCone,
        projectileCount,
        conditionalState.targetRadiusMeters,
        conditionalState.attackFalloffDistanceMeters,
    );
    const moddedMultishot = pelletHitEstimate?.nominalExpectedHits ?? projectileCount;
    const mergedBeamTick = weapon.tags.includes("BEAM") && weapon.trigger === "Held" && pelletHitEstimate === null;
    // Forced beam effects are resolved once after on-target beams merge. They
    // do not scale with the number of beams in that combined damage tick.
    const forcedProcCountMultiplier = mergedBeamTick ? 1 : moddedMultishot;
    const energyChannelNextHitBonusDamage = weapon.category === "Melee" &&
        weapon.selectedAttackIsAreaDamage === false &&
        Math.abs(moddedMultishot - 1) < 1e-9
        ? calculateEnergyChannelNextHitBonusDamage(
            getMaximumEffectNumber(mods, "energyChannelBonusDamagePerEnergy"),
            getMaximumEffectNumber(mods, "energyChannelMaximumBonusDamage"),
            energyChannelEnergySpent,
        )
        : 0;
    const avengingTruthStoredDamage = weapon.category === "Melee" &&
        (weapon.name === "Silva & Aegis" || weapon.name === "Silva & Aegis Prime") &&
        weapon.selectedAttackName === "Heavy Attack" &&
        weapon.selectedAttackIsAreaDamage === false &&
        Math.abs(moddedMultishot - 1) < 1e-9
        ? calculateAvengingTruthStoredDamage(
            getMaximumEffectNumber(mods, "avengingTruthDamageAbsorptionFraction"),
            avengingTruthIncomingDamageBlocked,
        )
        : 0;
    const basePelletHitEstimate = pelletHitEstimate
        ? estimatePelletHits(
            weapon.selectedAttackPelletSpreadCone,
            weapon.multishot,
            conditionalState.targetRadiusMeters,
            conditionalState.attackFalloffDistanceMeters,
        )
        : null;
    const baseHitCount = basePelletHitEstimate?.nominalExpectedHits ?? weapon.multishot;
    const extraProjectiles = Math.max(0, moddedMultishot - baseHitCount);
    const damageWeightedMultishot = moddedMultishot + extraProjectiles * multishotDamageBonus;
    // Broadhead buffs only one projectile. Its proportional seed contribution
    // is included once here, so status DoTs receive the damage bonus exactly
    // once rather than a faction-style second application on every tick.
    const procSeedDamageRatio = moddedMultishot > 0
        ? (damageWeightedMultishot + springLoadedBroadheadDamageBonus) / moddedMultishot
        : 1;
    // A held beam combines its rolled multishot into one damage instance. Each
    // damaging proc uses that instance's damage. Weight the rolled count by the
    // number of proc opportunities when reporting the average seed per proc.
    const beamMultishotFraction = moddedMultishot - Math.floor(moddedMultishot);
    const beamProcSeedScale = weapon.tags.includes("BEAM") && weapon.trigger === "Held" &&
        pelletHitEstimate === null && moddedMultishot > 0
        ? moddedMultishot + beamMultishotFraction * (1 - beamMultishotFraction) / moddedMultishot
        : 1;
    const isCriticalPrecisionBurstAttack = weapon.trigger === "Burst" && weapon.selectedAttackIsAreaDamage === false && (
        (weapon.name === "Tiberon" && weapon.selectedAttackName === "Normal Attack") ||
        (weapon.name === "Tiberon Prime" && weapon.selectedAttackName === "Burst")
    );
    const criticalPrecisionCritChanceBonus = isCriticalPrecisionBurstAttack
        ? Math.min(5, criticalPrecisionCritChancePerHeadshot * criticalPrecisionHeadshotProjectiles)
        : 0;
    critChanceBonus += criticalPrecisionCritChanceBonus;
    const unseenDreadCritDamageBonus = weapon.name === "Dread" &&
        weapon.selectedAttackIsAreaDamage === false && unseenDreadInvisibilityActive
        ? unseenDreadCritDamageBonusPerRank
        : 0;
    critMultBonus += unseenDreadCritDamageBonus;
    const isCriticalMutationBurstAttack =
        (weapon.name === "Catabolyst" || weapon.name === "Coda Catabolyst") &&
        weapon.selectedAttackName === "Primary" &&
        weapon.selectedAttackIsAreaDamage === false;
    const criticalMutationBonus = isCriticalMutationBurstAttack
        ? Math.min(3, criticalMutationCritChanceAndDamagePerKill * criticalMutationPriorKills)
        : 0;
    critChanceBonus += criticalMutationBonus;
    critMultBonus += criticalMutationBonus;
    const necrophagicVigorBonus = (weapon.name === "Hema" || weapon.name === "Coda Hema") &&
        weapon.selectedAttackIsAreaDamage !== true
        ? necrophagicVigorBonusFromHealthDrained(
            necrophagicVigorCritChanceAndDamagePer20HealthDrained,
            necrophagicVigorHealthDrained,
        )
        : 0;
    critChanceBonus += necrophagicVigorBonus;
    critMultBonus += necrophagicVigorBonus;
    const sentientBarrageEquipped = sentientBarrageCritChanceAndDamageBonusPerRank > 0;
    const sentientBarrageNextDischargeReady = weapon.name === "Battacor" &&
        weapon.selectedAttackName === "Secondary Fire" &&
        battacorAltFireChargeCount > 0 && sentientBarrageEquipped &&
        conditionalState.sentientBarrageNextDischargeReady === true;
    const sentientBarrageCritChanceAndDamageBonus = sentientBarrageNextDischargeReady
        ? sentientBarrageCritChanceAndDamageBonusPerRank
        : 0;
    critChanceBonus += sentientBarrageCritChanceAndDamageBonus;
    critMultBonus += sentientBarrageCritChanceAndDamageBonus;

    const comboTiersAboveBase = Math.max(0, meleeComboMultiplier - 1);
    const critChance = weapon.critChance * (1 + critChanceBonus + comboCritChanceBonus * comboTiersAboveBase) + finalCritChanceBonus;
    const externalVigilanteSetModCount = Number.isFinite(conditionalState.externalVigilanteSetModCount)
        ? Math.max(0, Math.min(6, Math.floor(conditionalState.externalVigilanteSetModCount ?? 0)))
        : 0;
    const totalVigilanteSetModCount = Math.min(6, vigilanteSetModCount + externalVigilanteSetModCount);
    const vigilanteCritTierEnhancementChance = weapon.category === "Primary"
        ? totalVigilanteSetModCount * 0.05
        : 0;
    const baseCritMultiplier = conditionalState.playerSlidingAtImpact &&
        Number.isFinite(weapon.selectedAttackSlideCritMultiplierOverride)
        ? weapon.selectedAttackSlideCritMultiplierOverride ?? weapon.critMultiplier
        : weapon.critMultiplier;
    const quantizedBaseCritMultiplier = quantizeBaseCriticalDamageMultiplier(baseCritMultiplier);
    const strainInfectionCritDamageBonus = weapon.category === "Melee" && !weapon.isExalted
        ? strainInfectionCritDamagePerCyst * strainInfectionCystsAtImpact
        : 0;
    critMultBonus += strainInfectionCritDamageBonus;
    const critMultiplier = quantizedBaseCritMultiplier * (1 + critMultBonus) + finalCritMultiplierBonus;
    const averageCritTier = Math.max(0, critChance) + Math.min(1, Math.max(0, critChance)) * vigilanteCritTierEnhancementChance;
    const statusChanceFromCritChanceBonus = Number.isFinite(weapon.selectedAttackBaseStatusChancePerCriticalChance) &&
        Number.isFinite(weapon.selectedAttackBaseStatusChancePerCriticalChanceCap)
        ? Math.min(
            Math.max(0, weapon.selectedAttackBaseStatusChancePerCriticalChanceCap ?? 0),
            Math.max(0, critChance * (weapon.selectedAttackBaseStatusChancePerCriticalChance ?? 0)),
        )
        : 0;
    const baseStatusChance = weapon.statusChance + statusChanceFromCritChanceBonus;
    const statusChance = (baseStatusChance * (
        1 + statusChanceBonus + selectedAreaDamageStatusChanceBonus + comboStatusChanceBonus * comboTiersAboveBase
    ) + finalStatusChanceBonus) * fluxOverdriveStatusChanceMultiplier *
        (isSpontaneousSingularityImpact ? spontaneousSingularityExpectedExplosionShare : 1);

    const magazineSize = ignoresReloadAndMagazine
        ? Math.max(1, weapon.selectedAttackIsIncarnon
            ? weapon.selectedAttackIncarnonAmmoCapacity ?? weapon.magazineSize
            : weapon.magazineSize)
        : moddedMagazineSize(weapon.magazineSize, magazineBonus, magazineCapacityFlatBonus);
    const reloadTimeWithoutDirectHitBuff = ignoresReloadAndMagazine
        ? weapon.reloadTime
        : weapon.reloadTime / (1 + reloadSpeedBonus);
    const canUseDirectHitReloadSpeedRule = directHitReloadSpeedBonus > 0 &&
        directHitReloadSpeedDurationSeconds > 0 &&
        !ignoresReloadAndMagazine &&
        !infiniteAmmoActive;
    const directHitReloadSpeedRule = canUseDirectHitReloadSpeedRule
        ? {
            durationSeconds: directHitReloadSpeedDurationSeconds,
            reloadDurationSeconds: weapon.reloadTime / (1 + reloadSpeedBonus + directHitReloadSpeedBonus),
        }
        : undefined;
    // The first attack happens before this trigger is active. Sustained DPS
    // assumes repeated direct hits keep the buff active; encounter scoring
    // starts unbuffed, then applies the duration rule to later reloads.
    const reloadTime = ignoresReloadAndMagazine
        ? weapon.reloadTime
        : weapon.reloadTime / (1 + reloadSpeedBonus + (canUseDirectHitReloadSpeedRule ? directHitReloadSpeedBonus : 0));
    const rateBonus = usesMeleeDamageModel(weapon.category)
        ? attackSpeedBonus
        : fireRateLocked ? 0 : fireRateBonus;
    const fireRate = effectiveFireRate(weapon, rateBonus, chargeAmmoPerShot, reloadTime, includeBowReload, chargeRateBonus);
    const burstFireRate = effectiveBurstFireRate(weapon, rateBonus, reloadTime, includeBowReload, fireRate, chargeRateBonus);
    const bowIncludesReloadInFireRate = isBowWeapon(weapon) && includeBowReload;
    const ammoCostPerShot = chargeAmmoPerShot;
    const initialAttackDelaySeconds = weapon.selectedAttackChargeAmmoPerSecond !== undefined &&
        weapon.selectedAttackChargeAmmoPerSecond > 0
        ? chargeAmmoPerShot / weapon.selectedAttackChargeAmmoPerSecond
        : moddedChargeTimeSeconds(weapon, rateBonus, chargeRateBonus);
    const unroundedShotsPerMag = magazineSize / (ammoCostPerShot * (1 - ammoEfficiencyBonus));
    const minimumMagazineAmmoToFire = weapon.selectedAttackAmmoGate?.minimumMagazineAmmoToFire ?? 0;
    const effectiveGatedAmmoCost = ammoCostPerShot * (1 - ammoEfficiencyBonus);
    const ammoGateSatisfied = minimumMagazineAmmoToFire <= 0 || (
        magazineSize + 1e-9 >= minimumMagazineAmmoToFire &&
        magazineSize + 1e-9 >= effectiveGatedAmmoCost
    );
    const gatedShotsPerMag = minimumMagazineAmmoToFire <= 0
        ? null
        : !ammoGateSatisfied
            ? 0
            : (() => {
                const effectiveAmmoCost = effectiveGatedAmmoCost;
                if (effectiveAmmoCost <= Number.EPSILON) return Number.MAX_SAFE_INTEGER;
                const minimumAmmoToStartAttack = Math.max(minimumMagazineAmmoToFire, effectiveAmmoCost);
                return Math.floor((magazineSize - minimumAmmoToStartAttack + 1e-9) / effectiveAmmoCost) + 1;
            })();
    // Ammo-efficiency remainders accumulate, and the Wiki treats a remaining
    // fraction below one ammo as the next shot. Preserve the historical
    // magazine/cost ratio without efficiency; round up only when efficiency
    // introduces a fractional-ammo remainder.
    const calculatedShotsPerMag = gatedShotsPerMag !== null
        ? gatedShotsPerMag
        : weapon.selectedAttackAutoSpoolShotSequence
        ? getFullySpooledMagazineAttackCount(
            weapon.selectedAttackAutoSpoolShotSequence,
            magazineSize,
            ammoEfficiencyBonus,
        )
        : ammoEfficiencyBonus > 0
            ? Math.max(1, Math.ceil(unroundedShotsPerMag - 1e-9))
            : unroundedShotsPerMag;
    const calculatedFiniteShotsPerMag = gatedShotsPerMag !== null
        ? gatedShotsPerMag
        : weapon.selectedAttackAutoSpoolShotSequence
        ? getAutoSpoolMagazineAttackCount(
            weapon.selectedAttackAutoSpoolShotSequence,
            magazineSize,
            ammoEfficiencyBonus,
        )
        : calculatedShotsPerMag;
    const shotsPerMag = infiniteAmmoActive && ammoGateSatisfied ? Number.MAX_SAFE_INTEGER : calculatedShotsPerMag;
    const finiteShotsPerMag = infiniteAmmoActive && ammoGateSatisfied ? Number.MAX_SAFE_INTEGER : calculatedFiniteShotsPerMag;
    const activeFirstShotMagazineDamageBonus = ignoresReloadAndMagazine || infiniteAmmoActive
        ? 0
        : Math.max(0, firstShotMagazineDamageBonus);
    const requestedLastShotMagazineDamageBonus = Math.max(0, lastShotMagazineDamageBonus);
    const lastShotMagazineInactiveReason = requestedLastShotMagazineDamageBonus <= 0
        ? null
        : weapon.isExalted
            ? "exalted-weapon"
            : weapon.selectedAttackIsIncarnon
                ? "incarnon-attack"
                : infiniteAmmoActive
                    ? "infinite-ammo"
                    : weapon.magazineSize < 6
                        ? "base-magazine-under-six"
                    : /catabolyst/i.test(weapon.name) && /reload.*explosion/i.test(weapon.selectedAttackName ?? "")
                        ? "unmodeled-reload-grenade"
                        : weapon.tags.includes("BEAM")
                            ? "continuous-weapon"
                            : Math.floor(calculatedShotsPerMag) < 2
                                ? "one-attack-per-magazine"
                                : null;
    const activeLastShotMagazineDamageBonus = lastShotMagazineInactiveReason === null
        ? requestedLastShotMagazineDamageBonus
        : 0;
    const firstShotMagazineDamageMultiplier = 1 + activeFirstShotMagazineDamageBonus;
    const lastShotMagazineDamageMultiplier = 1 +
        activeLastShotMagazineDamageBonus / Math.max(1, damageWeightedMultishot);
    const magazineAverageDamageMultiplier = shotsPerMag > 0
        ? 1 + (
            activeFirstShotMagazineDamageBonus +
            activeLastShotMagazineDamageBonus / Math.max(1, damageWeightedMultishot)
        ) / shotsPerMag
        : 1;
    const damageRampMultipliers = calculateDamageRampMultipliers(
        weapon.selectedAttackDamageRamp,
        shotsPerMag,
        fireRate,
        reloadTime,
        ignoresReloadAndMagazine || infiniteAmmoActive,
        activeFirstShotMagazineDamageBonus,
        activeLastShotMagazineDamageBonus / Math.max(1, damageWeightedMultishot),
    );
    const burstTiming = getModdedBurstTiming(weapon, rateBonus);
    const magazineDuration = (() => {
        if (infiniteAmmoActive) return 0;
        if (!burstTiming || shotsPerMag <= 0) return shotsPerMag / Math.max(0.0001, fireRate);
        // A partial final burst starts a new trigger cycle after reload.
        // Fractional magazines alternate between adjacent whole sizes.
        const shorter = Math.floor(shotsPerMag);
        const fraction = shotsPerMag - shorter;
        const triggers = (1 - fraction) * Math.ceil(shorter / burstTiming.burstCount) +
            fraction * Math.ceil((shorter + 1) / burstTiming.burstCount);
        return triggers / burstTiming.burstCycleRate +
            (shotsPerMag - triggers) * burstTiming.burstDelaySeconds;
    })();
    const magazineDutyCycle = shotsPerMag <= 0
        ? 0
        : ignoresReloadAndMagazine || infiniteAmmoActive || bowIncludesReloadInFireRate
        ? 1
        : burstTiming
            ? shotsPerMag / Math.max(0.0001, magazineDuration + Math.max(0, reloadTime)) / fireRate
            : reloadTime <= 0 ? 1 : magazineDuration / (magazineDuration + reloadTime);

    const procWeightBreakdown = emptyBreakdown();
    for (const key of DAMAGE_KEYS) {
        procWeightBreakdown[key] = quantizeDamageContribution(rawBreakdown[key], totalBase);
    }

    let procChanceByType: Partial<Record<DamageKey, number>> = {};
    const statusDamageWeightTotal = STATUS_DAMAGE_TYPES.reduce((sum, key) => {
        return statusImmuneTypes.has(key) ? sum : sum + procWeightBreakdown[key];
    }, 0);
    if (statusDamageWeightTotal > 0) {
        for (const key of STATUS_DAMAGE_TYPES) {
            if (statusImmuneTypes.has(key)) continue;
            if (procWeightBreakdown[key] > 0) procChanceByType[key] = procWeightBreakdown[key] / statusDamageWeightTotal;
        }
    }
    const baseProcChanceByType = { ...procChanceByType };
    const baseProcsPerShot = statusDamageWeightTotal > 0 ? moddedMultishot * statusChance : 0;
    const impactProcChance = procChanceByType.impact ?? 0;
    const lowFireRateApplies =
        impactStatusExtraProcLowFireRateThreshold > 0 &&
        fireRate < impactStatusExtraProcLowFireRateThreshold;
    const impactStatusMultiplier = lowFireRateApplies
        ? impactStatusExtraProcLowFireRateMultiplier
        : 1;
    const forcedProcsPerShot: Partial<Record<DamageKey, number>> = {};
    const guaranteedForcedProcsPerShot: Partial<Record<StatusDamageType, number>> = {};
    const extraProcsPerShot: Partial<Record<DamageKey, number>> = {};
    const unfilteredExtraProcsPerShot: Partial<Record<DamageKey, number>> = {};
    const independentRandomProcCountPerShot: Partial<Record<StatusDamageType, number>> = {};
    const independentRandomProcProbabilityByType: Partial<Record<StatusDamageType, number>> = {};
    const externalStatusTypes = filterExternalStatusTypesForTarget(
        options.conditionalState?.externalStatusTypes,
        statusImmuneTypes,
        options.statusStackCaps,
    );
    const externalStatusTypeSet = externalStatusTypes.length > 0
        ? new Set(externalStatusTypes)
        : EMPTY_EXTERNAL_STATUS_TYPE_SET;
    const addExtraProc = (key: DamageKey, value: number) => {
        if (!attackCanHitTarget || value <= 0) return;
        unfilteredExtraProcsPerShot[key] = (unfilteredExtraProcsPerShot[key] ?? 0) + value;
        if (key !== "true" && statusImmuneTypes.has(key)) return;
        extraProcsPerShot[key] = (extraProcsPerShot[key] ?? 0) + value;
    };
    for (const [type, countPerHit] of Object.entries(weapon.forcedProcs ?? {}) as Array<[WeaponForcedProcType, number]>) {
        if (!Number.isFinite(countPerHit)) continue;
        const countPerShot = attackCanHitTarget
            ? Math.max(0, forcedProcCountMultiplier) * Math.max(0, countPerHit)
            : 0;
        if (countPerShot <= 0 || statusImmuneTypes.has(type)) continue;
        forcedProcsPerShot[type] = countPerShot;
        guaranteedForcedProcsPerShot[type] = countPerShot;
        addExtraProc(type, countPerShot);
    }
    const addExpectedForcedProc = (type: WeaponForcedProcType, countPerShot: number) => {
        if (!attackCanHitTarget || countPerShot <= 0) return;
        if (!statusImmuneTypes.has(type)) {
            forcedProcsPerShot[type] = (forcedProcsPerShot[type] ?? 0) + countPerShot;
        }
        addExtraProc(type, countPerShot);
    };
    if (forcedImpactProcsPerMeleeHit > 0) {
        // Beast Claws are categorized as Companion weapons in the catalog;
        // Bell Ringer applies rank-scaled Impact statuses on each claw hit.
        addExpectedForcedProc("impact", forcedImpactProcsPerMeleeHit * Math.max(0, moddedMultishot));
    }
    const comboTriggeredProcDistributions = weapon.selectedAttackUsesMeleeComboMultiplier
        ? mods.flatMap((effect) => (effect?.meleeComboTriggeredProcDistributions ?? [])
            .filter((distribution) => meleeComboMultiplier >= distribution.minimumComboMultiplier))
        : [];
    for (const distribution of [...(weapon.forcedProcDistributions ?? []), ...comboTriggeredProcDistributions]) {
        if (!attackCanHitTarget) continue;
        const countPerShot = Math.max(0, forcedProcCountMultiplier) * Math.max(0, distribution.count);
        if (!Number.isFinite(countPerShot) || countPerShot <= 0) continue;
        if (distribution.mode === "damageWeighted") {
            // A weighted forced roll is independent of ordinary status chance,
            // but uses the same post-quantization, target-eligible damage mix.
            for (const type of STATUS_DAMAGE_TYPES) {
                addExpectedForcedProc(type, countPerShot * (baseProcChanceByType[type] ?? 0));
            }
            continue;
        }
        const types = [...new Set(distribution.types ?? [])];
        if (types.length === 0) continue;
        const expectedPerType = countPerShot / types.length;
        for (const type of types) addExpectedForcedProc(type, expectedPerType);
    }
    // Mods such as Internal Bleeding and Hemorrhage trigger from Impact status
    // applications, including forced procs that do not depend on status chance.
    // Forced distribution rolls are included in forcedProcsPerShot above.
    const impactProcsPerShot = baseProcsPerShot * impactProcChance + (forcedProcsPerShot.impact ?? 0);
    addExtraProc("magnetic", impactProcsPerShot * impactStatusAppliesMagneticChance * impactStatusMultiplier);
    addExtraProc("slash", impactProcsPerShot * impactStatusAppliesSlashChance * impactStatusMultiplier);
    addExtraProc("slash", forcedProcCountMultiplier * Math.min(1, critChance) * critAppliesSlashChance);

    const statusDurationMultiplier = Math.max(0, 1 + mods.reduce((sum, effect) => sum + (effect?.statusDurationBonus ?? 0), 0));
    const expectedStacksForRate = (type: StatusDamageType, ratePerSecond: number): number => {
        if (options.targetStatusState === "initial" || statusImmuneTypes.has(type)) return 0;
        const rule = STATUS_EFFECT_RULES[type];
        const stacks = Math.max(0, ratePerSecond) * rule.durationSeconds * statusDurationMultiplier;
        const targetCap = options.statusStackCaps?.[type];
        const cap = Number.isFinite(targetCap) && (targetCap ?? 0) >= 0
            ? Math.min(rule.maxStacks ?? Number.POSITIVE_INFINITY, targetCap ?? Number.POSITIVE_INFINITY)
            : rule.maxStacks;
        return cap === null ? stacks : Math.min(cap ?? Number.POSITIVE_INFINITY, stacks);
    };
    // Tau stacks affect later ordinary rolls for every other status type. Their
    // own expected rate is computed first and remains independent of that bonus.
    const tauProcRatePerSecond = (
        baseProcsPerShot * (baseProcChanceByType.tau ?? 0) + (extraProcsPerShot.tau ?? 0)
    ) * fireRate;
    const tauStackCap = Number.isFinite(options.statusStackCaps?.tau)
        ? Math.max(0, Math.min(STATUS_EFFECT_RULES.tau.maxStacks ?? 10, options.statusStackCaps?.tau ?? 0))
        : STATUS_EFFECT_RULES.tau.maxStacks ?? 10;
    const expectedTauStacks = Math.min(
        tauStackCap,
        expectedStacksForRate("tau", tauProcRatePerSecond) + (externalStatusTypeSet.has("tau") ? 1 : 0),
    );
    const tauStatusChanceMultiplier = 1 + scaleLinearCap(expectedTauStacks, 0.1, 1.0);
    // Prototype Shock Coils adds a second, independent status roll per hit.
    // Its base chance is scaled by the same additive and final Status Chance
    // bonuses as ordinary rolls, but it does not use damage-type weighting.
    for (const effect of mods) {
        if (!attackCanHitTarget) break;
        const independentProcs = effect?.independentStatusProcChanceByType;
        if (!independentProcs) continue;
        for (const [type, baseChance] of Object.entries(independentProcs) as Array<[StatusDamageType, number]>) {
            if (!Number.isFinite(baseChance) || baseChance <= 0) continue;
            const chanceWithMods = baseChance * (
                1 + statusChanceBonus + selectedAreaDamageStatusChanceBonus + comboStatusChanceBonus * comboTiersAboveBase
            ) + finalStatusChanceBonus;
            const fluxAdjustedChanceWithMods = chanceWithMods * fluxOverdriveStatusChanceMultiplier;
            const chanceWithTargetState = fluxAdjustedChanceWithMods * (type === "tau" ? 1 : tauStatusChanceMultiplier);
            const perHitChance = Math.min(
                1,
                Math.max(0, chanceWithTargetState) * (isSpontaneousSingularityImpact ? spontaneousSingularityExpectedExplosionShare : 1),
            );
            if (perHitChance <= 0) continue;
            const expectedCount = Math.max(0, moddedMultishot) * perHitChance;
            independentRandomProcCountPerShot[type] = (independentRandomProcCountPerShot[type] ?? 0) + expectedCount;
            addExtraProc(type, expectedCount);
            const probability = statusImmuneTypes.has(type)
                ? 0
                : probabilityAtLeastOneStatusProc(perHitChance, moddedMultishot, 1);
            independentRandomProcProbabilityByType[type] = 1 -
                (1 - (independentRandomProcProbabilityByType[type] ?? 0)) * (1 - probability);
        }
    }
    const procCountsPerShotByType: Partial<Record<DamageKey, number>> = {};
    let averageProcsPerShot = 0;
    for (let i = 0; i < STATUS_DAMAGE_TYPES.length; i++) {
        const type = STATUS_DAMAGE_TYPES[i]!;
        const ordinaryMultiplier = type === "tau" ? 1 : tauStatusChanceMultiplier;
        const ordinaryProcs = baseProcsPerShot * (baseProcChanceByType[type] ?? 0) * ordinaryMultiplier;
        const total = ordinaryProcs + (extraProcsPerShot[type] ?? 0);
        if (total > 0) {
            procCountsPerShotByType[type] = total;
            averageProcsPerShot += total;
        }
    }
    const procRatePerSecondByType: Partial<Record<DamageKey, number>> = {};
    if (averageProcsPerShot > 0) {
        procChanceByType = {};
        for (let i = 0; i < STATUS_DAMAGE_TYPES.length; i++) {
            const type = STATUS_DAMAGE_TYPES[i]!;
            const count = procCountsPerShotByType[type];
            if (count !== undefined) {
                procChanceByType[type] = count / averageProcsPerShot;
                procRatePerSecondByType[type] = count * fireRate;
            }
        }
    }

    const expectedStacksByType: Partial<Record<DamageKey, number>> = {};
    let directDamageStatusTypes = 0;
    let conditionOverloadStatusTypes = 0;
    let intrinsicDamageStatusTypes = 0;
    const directEligibleExternalStatusTypes = externalStatusTypes.length > 0
        ? new Set(externalStatusTypes.filter((type) => type !== "tau"))
        : EMPTY_EXTERNAL_STATUS_TYPE_SET;
    for (const type of STATUS_DAMAGE_TYPES) {
        const rate = procRatePerSecondByType[type] ?? 0;
        const expectedStackCount = expectedStacksForRate(type, rate);
        expectedStacksByType[type] = expectedStackCount;
        const targetCap = options.statusStackCaps?.[type];
        const isEligibleForWeaponProcs =
            !statusImmuneTypes.has(type) &&
            !(Number.isFinite(targetCap) && (targetCap ?? 0) <= 0);
        let presence = externalStatusTypeSet.has(type) ? 1 : 0;
        if (
            isEligibleForWeaponProcs &&
            options.targetStatusState !== "initial" &&
            !externalStatusTypeSet.has(type)
        ) {
            presence = probabilityAtLeastOnePoissonArrival(
                Math.max(0, rate) * STATUS_EFFECT_RULES[type].durationSeconds * statusDurationMultiplier,
            );
        }
        conditionOverloadStatusTypes += presence;
        intrinsicDamageStatusTypes += presence;
        if (directEligibleExternalStatusTypes.has(type) || (type !== "tau" && !externalStatusTypeSet.has(type))) {
            directDamageStatusTypes += presence;
        }
    }
    const activeWeaponUniqueStatusTypes = options.targetStatusState === "initial" || !attackCanHitTarget
        ? undefined
        : weapon.uniqueStatusProcs;
    const activeExternalUniqueStatusTypes = externalStatusTypes.length > 0
        ? externalStatusTypes.filter(isUniqueStatusType)
        : undefined;
    const activeUniqueStatusTypes = activeWeaponUniqueStatusTypes?.length || activeExternalUniqueStatusTypes?.length
        ? unionUniqueStatusTypes(
            activeWeaponUniqueStatusTypes ?? EMPTY_WEAPON_UNIQUE_STATUS_TYPES,
            activeExternalUniqueStatusTypes ?? EMPTY_WEAPON_UNIQUE_STATUS_TYPES,
        )
        : EMPTY_EXTERNAL_STATUS_TYPE_SET;
    conditionOverloadStatusTypes = Math.min(16, conditionOverloadStatusTypes + activeUniqueStatusTypes.size);
    intrinsicDamageStatusTypes = Math.min(16, intrinsicDamageStatusTypes + activeUniqueStatusTypes.size);
    directDamageStatusTypes = Math.min(16, directDamageStatusTypes + activeUniqueStatusTypes.size);
    const conditionOverloadApplies =
        conditionOverloadDamagePerStatusBonus > 0 &&
        weapon.category === "Melee" &&
        weapon.selectedAttackIgnoresConditionOverload !== true;
    const appliedConditionOverloadBonus = conditionOverloadApplies
        ? conditionOverloadDamagePerStatusBonus
        : 0;
    const externalStatusTypeCount = Number.isFinite(options.conditionalState?.externalStatusTypeCount)
        ? Math.max(0, Math.min(16, Math.floor(options.conditionalState?.externalStatusTypeCount ?? 0)))
        : 0;
    conditionOverloadStatusTypes = Math.min(16, conditionOverloadStatusTypes + externalStatusTypeCount);
    const damageBracket = Math.max(0.0001, 1 + damageBonus);
    const conditionOverloadDamageBracket =
        damageBracket + appliedConditionOverloadBonus * conditionOverloadStatusTypes;
    const conditionOverloadDamageMultiplier = conditionOverloadDamageBracket / damageBracket;
    const conditionOverloadTotalBase = Math.max(0, totalBase * conditionOverloadDamageMultiplier);

    const critAverageMultiplier = avgHitDamageMultiplier(
        critChance,
        critMultiplier,
        nonCriticalHitDamageProcs,
        undefined,
        vigilanteCritTierEnhancementChance,
    );
    const headshotEligibleCategory = weapon.category === "Primary" || weapon.category === "Secondary" || weapon.category === "Arch-Gun";
    const hitLocation: HitLocationDamageProfile = {
        headshotRate: Number.isFinite(options.hitLocation?.headshotRate)
            ? Math.max(0, Math.min(1, options.hitLocation?.headshotRate ?? 0))
            : 0,
        headshotMultiplier: Number.isFinite(options.hitLocation?.headshotMultiplier)
            ? Math.max(0, options.hitLocation?.headshotMultiplier ?? 1)
            : 1,
        criticalHeadshotMultiplier: Number.isFinite(options.hitLocation?.criticalHeadshotMultiplier)
            ? Math.max(0, options.hitLocation?.criticalHeadshotMultiplier ?? 2)
            : 2,
        headshotMultiplierBonus,
        bodyshotDamageBonus,
        headIsWeakPoint: options.hitLocation?.headIsWeakPoint === true,
        weakPointDamageBonus,
        weakPointCritChanceBonus,
        headshotCritChanceMultiplier: (
            (weapon.name === "Magnus" || weapon.name === "Magnus Prime") &&
            canHeadshot && normalizeHitShare(options.hitLocation?.headshotRate) > 0 && deadlyManeuversShotsRemaining > 0
        )
            ? 1 + deadlyManeuversHeadshotCritChanceBonus
            : 1,
        headshotCritChanceMultiplierActiveShotShare: (
            (weapon.name === "Magnus" || weapon.name === "Magnus Prime") &&
            canHeadshot && normalizeHitShare(options.hitLocation?.headshotRate) > 0 && deadlyManeuversShotsRemaining > 0
        )
            ? deadlyManeuversShotsRemaining / 2
            : 1,
        canHeadshot: headshotEligibleCategory && weapon.selectedAttackIsAreaDamage !== true &&
            options.hitLocation?.canHeadshot !== false,
    };
    // The first faction multiplier belongs in each stored proc seed. The second
    // is applied with the remaining DoT multipliers after the accumulator and status coefficient.
    const dotSeedPerProcBeforeConditionOverload =
        Math.fround(
            Math.fround(Math.fround(totalBase * Math.max(0, 1 + factionDamageBonus)) * critAverageMultiplier) *
            procSeedDamageRatio * beamProcSeedScale,
        );
    const dotSeedPerProc =
        Math.fround(
            Math.fround(Math.fround(conditionOverloadTotalBase * Math.max(0, 1 + factionDamageBonus)) * critAverageMultiplier) *
            procSeedDamageRatio * beamProcSeedScale,
        );
    const externalHeatElementalDamageBonus = Number.isFinite(options.conditionalState?.externalHeatElementalDamageBonus)
        ? Math.max(-1, options.conditionalState?.externalHeatElementalDamageBonus ?? 0)
        : 0;
    const externalHeatFactionDamageBonus = Number.isFinite(options.conditionalState?.externalHeatFactionDamageBonus)
        ? Math.max(-1, options.conditionalState?.externalHeatFactionDamageBonus ?? 0)
        : 0;
    const dotHitLocationMultiplier = (type: StatusDamageType) => getHitLocationDotDamageMultiplier(
        critChance,
        critMultiplier,
        hitLocation,
        type,
        vigilanteCritTierEnhancementChance,
    );
    const dotRemainingMultiplier = (elementalBonus: number, inheritedFactionDamageBonus = factionDamageBonus) => Math.fround(
        Math.fround(
            Math.fround(Math.max(0, statusDamageMultiplier)) *
            Math.fround(Math.max(0, 1 + elementalBonus)),
        ) * Math.fround(Math.max(0, 1 + inheritedFactionDamageBonus)),
    );
    const slashDotTickDamagePerProc = statusImmuneTypes.has("slash")
        ? 0
        : statusDotTickDamage(dotSeedPerProc * dotHitLocationMultiplier("slash"), "slash", dotRemainingMultiplier(0), 0);

    const totalPrimaryElementBonus = (type: "heat" | "cold" | "electricity" | "toxin") => {
        const modBonus = mods.reduce((sum, effect) => {
            if (!effect) return sum;
            if (elementalDamageConversion) {
                if (type !== elementalDamageConversion) return sum;
                return sum + (effect.heatBonus ?? 0) + (effect.coldBonus ?? 0) +
                    (effect.electricityBonus ?? 0) + (effect.toxinBonus ?? 0);
            }
            switch (type) {
                case "heat": return sum + (effect.heatBonus ?? 0);
                case "cold": return sum + (effect.coldBonus ?? 0);
                case "electricity": return sum + (effect.electricityBonus ?? 0);
                case "toxin": return sum + (effect.toxinBonus ?? 0);
            }
        }, 0);
        return modBonus + conditionalPrimaryElementBonuses.reduce(
            (sum, entry) => sum + ((elementalDamageConversion ?? entry.type) === type ? entry.value : 0),
            0,
        );
    };
    // Magnetic's forced Electricity proc on Shield/Overguard break receives
    // Status Damage and faction bonuses twice, plus ordinary Electricity mods.
    // It is based on the target's broken pool maximum, not the weapon's damage
    // bracket, so generic base-damage and Condition Overload bonuses do not apply.
    const magneticBreakElectricSourceMultiplier = options.includeDoTTickDetails === false
        ? 1
        : Math.pow(Math.max(0, statusDamageMultiplier), 2) *
            Math.max(0, 1 + totalPrimaryElementBonus("electricity")) *
            Math.pow(Math.max(0, 1 + factionDamageBonus), 2);
    const dotConfig: Partial<Record<StatusDamageType, { elementalBonus: number }>> = {
        slash: { elementalBonus: 0 },
        electricity: { elementalBonus: totalPrimaryElementBonus("electricity") },
        heat: { elementalBonus: totalPrimaryElementBonus("heat") },
        toxin: { elementalBonus: totalPrimaryElementBonus("toxin") },
        gas: { elementalBonus: gasBonus + conditionalDirectBonusBreakdown.gas },
    };

    const dotDamagePerShotByType: Partial<Record<DamageKey, number>> = {};
    const dotDpsByType: Partial<Record<DamageKey, number>> = {};
    const dotTickDamagePerProcByType: Partial<Record<DamageKey, number>> = {};
    const dotTickDamagePerProcBeforeConditionOverloadByType: Partial<Record<DamageKey, number>> = {};
    const dotTickAccumulatorDamageByType: Partial<Record<DamageKey, number>> = {};
    const dotDamagePerApplicationSeedByType: Partial<Record<DamageKey, number>> = {};
    const dotDamagePerApplicationAccumulatorByType: Partial<Record<DamageKey, number>> = {};
    let heatDotTickDamagePerProcWhenExternallyInherited = 0;
    let heatDotAccumulatorDamagePerTickWhenExternallyInherited = 0;
    let dotDamagePerShot = 0;
    let dotDps = 0;
    const externalHeatStatusPresenceProbability = Number.isFinite(options.conditionalState?.externalHeatStatusPresenceProbability)
        ? Math.max(0, Math.min(1, options.conditionalState?.externalHeatStatusPresenceProbability ?? 0))
        : 0;
    const externalHeatRemainingMultiplier = dotRemainingMultiplier(
        externalHeatElementalDamageBonus,
        externalHeatFactionDamageBonus,
    );
    const independentDotStacks = new Set<StatusDamageType>(["slash", "toxin"]);
    for (const [key, config] of Object.entries(dotConfig) as Array<[StatusDamageType, { elementalBonus: number }]>) {
        const expectedProcsPerShotForType = averageProcsPerShot * (procChanceByType[key] ?? 0);
        if (expectedProcsPerShotForType <= 0) continue;
        const hitLocationMultiplier = dotHitLocationMultiplier(key);
        const dotSeedPerProcForType = dotSeedPerProc * hitLocationMultiplier;
        const dotSeedPerProcBeforeConditionOverloadForType = dotSeedPerProcBeforeConditionOverload * hitLocationMultiplier;
        const rule = STATUS_EFFECT_RULES[key];
        const duration = rule.durationSeconds * statusDurationMultiplier;
        if (duration <= 0) continue;
        const includePerAttackDotEstimate = options.includeDoTTickDetails !== false;
        const tickCount = includePerAttackDotEstimate ? countStatusDamageTicks(key, duration) : 0;
        const remainingMultiplier = dotRemainingMultiplier(config.elementalBonus);
        const procRate = procRatePerSecondByType[key] ?? 0;

        if (key === "heat" && !statusImmuneTypes.has("heat")) {
            heatDotTickDamagePerProcWhenExternallyInherited = statusDotTickDamage(
                dotSeedPerProcBeforeConditionOverloadForType,
                "heat",
                externalHeatRemainingMultiplier,
                0,
            );
            heatDotAccumulatorDamagePerTickWhenExternallyInherited = statusDotTickDamage(
                0,
                "heat",
                externalHeatRemainingMultiplier,
                1,
            );
        }

        if (includePerAttackDotEstimate && tickCount > 0) {
            const baseProcProbability = probabilityAtLeastOneStatusProc(
                statusChance * (key === "tau" ? 1 : tauStatusChanceMultiplier),
                moddedMultishot,
                baseProcChanceByType[key] ?? 0,
            );
            // Some weapon-specific forced-proc rules are conditional/dependent. Their
            // expected count is known, but occurrence probability is an explicit approximation.
            const otherExtraProcCount = Math.max(0,
                (extraProcsPerShot[key] ?? 0) - (independentRandomProcCountPerShot[key] ?? 0),
            );
            const forcedProcProbability = Math.min(1, otherExtraProcCount);
            const independentRandomProcProbability = independentRandomProcProbabilityByType[key] ?? 0;
            const probabilityOfAnyProc = 1 - (1 - baseProcProbability) *
                (1 - forcedProcProbability) * (1 - independentRandomProcProbability);
            const seedSumFromAttack = expectedProcsPerShotForType * dotSeedPerProcForType;
            const seedSumBeforeConditionOverload = expectedProcsPerShotForType * dotSeedPerProcBeforeConditionOverloadForType;
            const seedTickDamageBeforeConditionOverload = statusDotTickDamage(
                dotSeedPerProcBeforeConditionOverloadForType,
                key,
                remainingMultiplier,
                0,
            );

            // Keep the independent seed and consolidated +1 tick accumulator
            // separate so the encounter simulator can refresh Heat stacks
            // without duplicating the accumulator once per proc.
            dotTickDamagePerProcByType[key] = statusDotTickDamage(
                dotSeedPerProcForType,
                key,
                remainingMultiplier,
                0,
            );
            dotTickDamagePerProcBeforeConditionOverloadByType[key] = seedTickDamageBeforeConditionOverload;
            dotTickAccumulatorDamageByType[key] = statusDotTickDamage(
                0,
                key,
                remainingMultiplier,
                1,
            );

            const perShotTicksForMultiplier = (tickMultiplier: number) => independentDotStacks.has(key)
                ? expectedProcsPerShotForType * statusDotTickDamage(
                    dotSeedPerProcForType,
                    key,
                    tickMultiplier,
                )
                : statusDotTickDamage(
                    seedSumFromAttack,
                    key,
                    tickMultiplier,
                    probabilityOfAnyProc,
                );
            const perShotTicks = key === "heat"
                ? perShotTicksForMultiplier(remainingMultiplier) * (1 - externalHeatStatusPresenceProbability) +
                    perShotTicksForMultiplier(externalHeatRemainingMultiplier) * externalHeatStatusPresenceProbability
                : perShotTicksForMultiplier(remainingMultiplier);
            const perShotDamage = perShotTicks * tickCount;
            dotDamagePerShotByType[key] = perShotDamage;
            dotDamagePerShot += perShotDamage;

            const perShotTicksBeforeConditionOverloadForMultiplier = (tickMultiplier: number) => independentDotStacks.has(key)
                ? expectedProcsPerShotForType * statusDotTickDamage(
                    dotSeedPerProcBeforeConditionOverloadForType,
                    key,
                    tickMultiplier,
                )
                : statusDotTickDamage(
                    seedSumBeforeConditionOverload,
                    key,
                    tickMultiplier,
                    probabilityOfAnyProc,
                );
            const perShotTicksBeforeConditionOverload = key === "heat"
                ? perShotTicksBeforeConditionOverloadForMultiplier(remainingMultiplier) * (1 - externalHeatStatusPresenceProbability) +
                    perShotTicksBeforeConditionOverloadForMultiplier(externalHeatRemainingMultiplier) * externalHeatStatusPresenceProbability
                : perShotTicksBeforeConditionOverloadForMultiplier(remainingMultiplier);
            const seedDamagePerApplication = seedTickDamageBeforeConditionOverload * tickCount;
            const accumulatorDamagePerShot = Math.max(
                0,
                perShotTicksBeforeConditionOverload * tickCount -
                    expectedProcsPerShotForType * seedDamagePerApplication,
            );
            dotDamagePerApplicationSeedByType[key] = seedDamagePerApplication;
            dotDamagePerApplicationAccumulatorByType[key] =
                accumulatorDamagePerShot / expectedProcsPerShotForType;
        }

        // At steady state, every independent Slash/Toxin stack contributes one
        // tick per second. Heat/Electricity/Gas combine active seeds into one tick
        // group, so the accumulator's +1 is added once per active pulse group.
        const activeStackExpectation = procRate * duration;
        const probabilityOfActiveTickGroup = 1 - Math.exp(-activeStackExpectation);
        const cappedActiveStackExpectation = rule.maxStacks === null
            ? activeStackExpectation
            : Math.min(rule.maxStacks, activeStackExpectation);
        const steadyStateTickDamageForMultiplier = (tickMultiplier: number) => independentDotStacks.has(key)
            ? procRate * duration * statusDotTickDamage(
                dotSeedPerProcForType,
                key,
                tickMultiplier,
            )
            : statusDotTickDamage(
                cappedActiveStackExpectation * dotSeedPerProcForType,
                key,
                tickMultiplier,
                probabilityOfActiveTickGroup,
            );
        const steadyStateTickDamage = key === "heat"
            ? steadyStateTickDamageForMultiplier(remainingMultiplier) * (1 - externalHeatStatusPresenceProbability) +
                steadyStateTickDamageForMultiplier(externalHeatRemainingMultiplier) * externalHeatStatusPresenceProbability
            : independentDotStacks.has(key)
            ? procRate * duration * statusDotTickDamage(
                dotSeedPerProcForType,
                key,
                remainingMultiplier,
            )
            : statusDotTickDamage(
                cappedActiveStackExpectation * dotSeedPerProcForType,
                key,
                remainingMultiplier,
                probabilityOfActiveTickGroup,
            );
        // Chamber bonuses increase the status seed from the first ammo-consuming
        // hit in each magazine too, so steady-state DoT must use the same
        // magazine-average multiplier as direct damage.
        dotDpsByType[key] = steadyStateTickDamage * magazineAverageDamageMultiplier;
        dotDps += dotDpsByType[key] ?? 0;
    }

    // Burning Hate's target-side effect is permanent after Hate damages a
    // Heat-afflicted target. The steady-state DoT estimate assumes that a
    // weapon capable of applying Heat has reached that state; finite encounter
    // scoring instead advances the trigger and proc timing event by event.
    const steadyStateTargetStatusDamageMultiplier = targetStatusDamageVulnerabilityBonus > 0 &&
        ((procRatePerSecondByType.heat ?? 0) > 0 ||
            (options.conditionalState?.externalHeatStatusPresenceProbability ?? 0) > 0)
        ? 1 + targetStatusDamageVulnerabilityBonus
        : 1;
    if (steadyStateTargetStatusDamageMultiplier !== 1) {
        dotDps = 0;
        for (const type of STATUS_DAMAGE_TYPES) {
            if ((dotDpsByType[type] ?? 0) <= 0) continue;
            dotDpsByType[type] = (dotDpsByType[type] ?? 0) * steadyStateTargetStatusDamageMultiplier;
            dotDps += dotDpsByType[type] ?? 0;
        }
    }

    // Status presence is a Poisson mean-field, avoiding a hard threshold on fractional stacks.
    const directDamagePerStatusWeight = directDamagePerStatusBonus * directDamageStatusTypes;
    const intrinsicDamagePerStatusBonus = weapon.selectedAttackIsAreaDamage === true
        ? 0
        : Math.max(0, weapon.intrinsicDamagePerStatusBonus ?? 0);
    const intrinsicDamagePerStatusMode = weapon.intrinsicDamagePerStatusMode ?? "additiveBase";
    const intrinsicDamagePerStatusWeight = intrinsicDamagePerStatusBonus * intrinsicDamageStatusTypes;
    const damageBracketWithIntrinsicBonus = intrinsicDamagePerStatusMode === "multiplicativeBase"
        ? conditionOverloadDamageBracket * (1 + intrinsicDamagePerStatusWeight)
        : conditionOverloadDamageBracket + intrinsicDamagePerStatusWeight;
    const combinedPerStatusDamageMultiplier =
        (damageBracketWithIntrinsicBonus + directDamagePerStatusWeight) / damageBracket;
    const directDamagePerStatusMultiplier =
        combinedPerStatusDamageMultiplier / conditionOverloadDamageMultiplier;

    const directRawBreakdown = emptyBreakdown();
    for (const key of DAMAGE_KEYS) {
        directRawBreakdown[key] = rawBreakdown[key] * combinedPerStatusDamageMultiplier;
    }

    const damageBreakdownBeforePerStatus = emptyBreakdown();
    for (const key of DAMAGE_KEYS) {
        damageBreakdownBeforePerStatus[key] = quantizeDamageContribution(rawBreakdown[key], totalBase);
    }
    const selectedAttackName = (weapon.selectedAttackName ?? "").toLowerCase();
    const isGlaive = /\/glaives?\//i.test(weapon.uniqueName) || /\bglaive\b/i.test(weapon.weaponType);
    const unsupportedThrownCharge = isGlaive && /\b(?:charged|heavy)\s+throw\b/.test(selectedAttackName);
    const activeShatteringImpactBaseArmorPerHit =
        weapon.category === "Melee" &&
        !unsupportedThrownCharge &&
        damageBreakdownBeforePerStatus.impact > 0
            ? shatteringImpactBaseArmorPerHit
            : 0;
    const damageBreakdown = emptyBreakdown();
    for (const key of DAMAGE_KEYS) {
        damageBreakdown[key] = quantizeDamageContribution(directRawBreakdown[key], conditionOverloadTotalBase * directDamagePerStatusMultiplier);
    }

    const totalDamage = totalDamageOf(damageBreakdown);
    const attackDamageEquivalent = damageWeightedMultishot + springLoadedBroadheadDamageBonus;
    const arsenalDamage = totalDamageOf(directRawBreakdown) * attackDamageEquivalent;
    const expectedHitDamageMultiplier = avgHitDamageMultiplier(
        critChance,
        critMultiplier,
        nonCriticalHitDamageProcs,
        hitLocation,
        vigilanteCritTierEnhancementChance,
    );
    const expectedHitDamageMultiplierWithoutDeadlyManeuvers = options.includeDpsSummaries !== false && deadlyManeuversHeadshotCritChanceBonus > 0
        ? avgHitDamageMultiplier(
            critChance,
            critMultiplier,
            nonCriticalHitDamageProcs,
            { ...hitLocation, headshotCritChanceMultiplier: 1, headshotCritChanceMultiplierActiveShotShare: 1 },
            vigilanteCritTierEnhancementChance,
        )
        : expectedHitDamageMultiplier;
    const averageShotDamage = totalDamage * attackDamageEquivalent * expectedHitDamageMultiplier;
    const averageShotDamageWithoutDeadlyManeuvers = totalDamage * attackDamageEquivalent *
        expectedHitDamageMultiplierWithoutDeadlyManeuvers;

    const coldStacks = expectedStacksByType.cold ?? 0;
    const heatStacks = expectedStacksByType.heat ?? 0;
    const viralStacks = expectedStacksByType.viral ?? 0;
    const corrosiveStacks = expectedStacksByType.corrosive ?? 0;
    const magneticStacks = expectedStacksByType.magnetic ?? 0;
    const punctureStacks = expectedStacksByType.puncture ?? 0;
    const impactStacks = expectedStacksByType.impact ?? 0;
    const gasStacks = expectedStacksByType.gas ?? 0;
    const radiationStacks = expectedStacksByType.radiation ?? 0;
    const tauStacks = expectedStacksByType.tau ?? 0;

    const coldSlow = coldStacks >= 10 ? 1 : scaleForStacks(Math.min(coldStacks, 9), 0.5, 0.05, 0.9);
    // Wiki: direct hits gain +0.1 on the first proc and +0.05 per subsequent proc, max +0.50 at 9 stacks.
    // At 10 stacks they freeze and gain +1.0; the bonus does not apply to Area of Effect damage.
    const coldCritDamageBonus = weapon.selectedAttackIsAreaDamage === true
        ? 0
        : coldStacks >= 10
            ? 1.0
            : scaleForStacks(Math.min(coldStacks, 9), 0.1, 0.05, 0.5);
    const viralHealthDamageBonus = scaleForStacks(viralStacks, 1.0, 0.25, 3.25);
    const heatArmorStrip = Math.min(0.5, 0.5 * Math.min(1, heatStacks));
    const corrosiveArmorStrip = scaleForStacks(corrosiveStacks, 0.26, 0.06, 0.8);
    const magneticShieldDamageBonus = scaleForStacks(magneticStacks, 1.0, 0.25, 3.25);
    const radiationAllyDamageBonus = scaleForStacks(radiationStacks, 1.0, 0.5, 5.5);
    const punctureEnemyDamageReduction = scaleForStacks(punctureStacks, 0.4, 0.1, 0.8);
    // Puncture's flat received-critical-chance bonus excludes area damage. The
    // weapon catalog marks attacks as area damage only when the source attack row
    // explicitly identifies them as AoE; unknown classifications keep the
    // single-target weapon-hit behavior and remain an audit limitation.
    const punctureCritChanceBonus = weapon.selectedAttackIsAreaDamage
        ? 0
        : scaleLinearCap(punctureStacks, 0.05, 0.25);
    const impactMercyThresholdBonus = scaleLinearCap(impactStacks, 0.08, 0.4);
    const expectedBlastProcsPerShot = averageProcsPerShot * (procChanceByType.blast ?? 0);
    // Blast records a per-stack hit value H. Current Damage/Calculation
    // applies modded base damage, expected crit, double faction, and Status
    // Damage; physical/elemental bonuses only affect whether the proc occurs.
    const blastStackHitDamagePerProc = Math.fround(
        Math.fround(
            Math.fround(dotSeedPerProc * dotHitLocationMultiplier("blast")) * Math.fround(Math.max(0, statusDamageMultiplier)),
        ) * Math.fround(Math.max(0, 1 + factionDamageBonus)),
    );
    const blastStackHitDamagePerProcBeforeConditionOverload = Math.fround(
        Math.fround(
            Math.fround(dotSeedPerProcBeforeConditionOverload * dotHitLocationMultiplier("blast")) * Math.fround(Math.max(0, statusDamageMultiplier)),
        ) * Math.fround(Math.max(0, 1 + factionDamageBonus)),
    );
    const blastExpiryDamagePerProc = blastStackExpiryDamage(blastStackHitDamagePerProc);
    const blastExpectedExpiryDamagePerShot = blastExpiryDamagePerProc * expectedBlastProcsPerShot;
    const gasCloudRadius = gasCloudRadiusFromStacks(gasStacks);
    const tauStatusVulnerability = scaleLinearCap(
        Math.min(tauStackCap, tauStacks + (externalStatusTypeSet.has("tau") ? 1 : 0)),
        0.1,
        1.0,
    );

    const nightwatchNapalmEnabled = mods.some((effect) => (effect?.nightwatchNapalmEffect ?? 0) > 0) &&
        (weapon.uniqueName === "/Lotus/Weapons/ClanTech/Chemical/RocketLauncher" ||
            weapon.uniqueName === "/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Ogris/KuvaOgris") &&
        /^(rocket impact|rocket explosion)$/i.test(weapon.selectedAttackName ?? "");
    const nightwatchNapalm = nightwatchNapalmEnabled
        ? (() => {
            const directDamagePerProjectilePerTick = 150 *
                Math.max(0, 1 + damageBonus) *
                Math.max(0, 1 + (weapon.valenceBonusPct ?? 0));
            const heatBonus = totalPrimaryElementBonus("heat");
            const heatStatusDurationSeconds = 3 * statusDurationMultiplier;
            const heatStatusTickCount = countStatusDamageTicks("heat", heatStatusDurationSeconds);
            const heatDotRemainingMultiplier = dotRemainingMultiplier(heatBonus);
            const heatDotDamagePerProcPerTick = statusImmuneTypes.has("heat")
                ? 0
                : statusDotTickDamage(
                    directDamagePerProjectilePerTick * Math.max(0, 1 + factionDamageBonus),
                    "heat",
                    heatDotRemainingMultiplier,
                    0,
                );
            const heatDotAccumulatorDamagePerTick = statusImmuneTypes.has("heat")
                ? 0
                : statusDotTickDamage(0, "heat", heatDotRemainingMultiplier, 1);
            const heatDotDamagePerProcPerTickWhenExternallyInherited = statusImmuneTypes.has("heat")
                ? 0
                : statusDotTickDamage(
                    directDamagePerProjectilePerTick * Math.max(0, 1 + factionDamageBonus),
                    "heat",
                    externalHeatRemainingMultiplier,
                    0,
                );
            const heatDotAccumulatorDamagePerTickWhenExternallyInherited = statusImmuneTypes.has("heat")
                ? 0
                : statusDotTickDamage(0, "heat", externalHeatRemainingMultiplier, 1);
            const expectedHeatProcsPerSecond = fireRate * moddedMultishot * 6 * 0.68;
            const expectedActiveHeatProcs = expectedHeatProcsPerSecond * heatStatusDurationSeconds;
            const heatGroupPresenceProbability = 1 - Math.exp(-expectedActiveHeatProcs);
            const heatDotDamagePerProcPerTickForSteadyState = heatDotDamagePerProcPerTick *
                (1 - externalHeatStatusPresenceProbability) +
                heatDotDamagePerProcPerTickWhenExternallyInherited * externalHeatStatusPresenceProbability;
            const heatDotAccumulatorDamagePerTickForSteadyState = heatDotAccumulatorDamagePerTick *
                (1 - externalHeatStatusPresenceProbability) +
                heatDotAccumulatorDamagePerTickWhenExternallyInherited * externalHeatStatusPresenceProbability;
            return {
                directDamagePerProjectilePerTick,
                directDamagePerSecond: directDamagePerProjectilePerTick * moddedMultishot * 6 * fireRate,
                heatProcChancePerTick: 0.68,
                heatStatusDurationSeconds,
                heatDotDamagePerProcPerTick,
                heatDotAccumulatorDamagePerTick,
                heatDotDamagePerProcPerTickWhenExternallyInherited,
                heatDotAccumulatorDamagePerTickWhenExternallyInherited,
                heatStatusDamagePerSecond: heatStatusTickCount > 0
                    ? heatDotDamagePerProcPerTickForSteadyState * expectedActiveHeatProcs +
                        heatDotAccumulatorDamagePerTickForSteadyState * heatGroupPresenceProbability
                    : 0,
            };
        })()
        : undefined;

    const modded: ModdedWeaponStats = {
        rawDamageBreakdown: directRawBreakdown,
        rawDamageBreakdownBeforePerStatus: rawBreakdown,
        physicalDamageConversion: physicalDamageConversion ?? null,
        elementalDamageConversion: elementalDamageConversion ?? null,
        sentientIncisionDamageType,
        sentientIncisionDamageBonus: activeSentientIncisionDamageBonus,
        attackDamageFalloff,
        baseDamageTotal: baseDamageTotal * slamAttackDamageMultiplier * meleeAttackComboDamageMultiplier,
        arsenalDamage,
        singleProjectileDamageBonus: springLoadedBroadheadDamageBonus,
        singleProjectileDamageMinDistanceMeters: springLoadedBroadheadMinDistanceMeters,
        totalDamageBonus: damageBonus,
        tennokaiAttackActive,
        tennokaiAttackProbability,
        tennokaiKillChainActive,
        tennokaiDamageBonus,
        tennokaiChainedDamageBonus,
        tennokaiCritDamageBonus,
        tennokaiStatusChanceBonus,
        factionDamageBonus,
        timedConditionalDamageStacks,
        averageShotDamage,
        expectedHitDamageMultiplier,
        hitLocation,
        headshotMultiplierBonus,
        bodyshotDamageBonus,
        firstShotMagazineDamageBonus: activeFirstShotMagazineDamageBonus,
        firstShotMagazineDamageMultiplier,
        lastShotMagazineDamageBonus: activeLastShotMagazineDamageBonus,
        lastShotMagazineDamageMultiplier,
        lastShotMagazineRequestedDamageBonus: requestedLastShotMagazineDamageBonus,
        lastShotMagazineInactiveReason,
        magazineAverageDamageMultiplier,
        quantizedBaseCritMultiplier,
        critChance,
        critMultiplier,
        strainInfectionCritDamageBonus,
        strainFeverDamageBonus,
        strainInfectionCystsAtImpact,
        dreadfulKillshotBonus,
        dreadfulKillshotCurrentHealth,
        necrophagicVigorBonus,
        necrophagicVigorHealthDrained,
        deadlyManeuversHeadshotCritChanceBonus: (
            (weapon.name === "Magnus" || weapon.name === "Magnus Prime") &&
            canHeadshot && normalizeHitShare(options.hitLocation?.headshotRate) > 0 && deadlyManeuversShotsRemaining > 0
        ) ? deadlyManeuversHeadshotCritChanceBonus : 0,
        deadlyManeuversShotsRemaining: (
            (weapon.name === "Magnus" || weapon.name === "Magnus Prime") &&
            canHeadshot && deadlyManeuversHeadshotCritChanceBonus > 0
        ) ? deadlyManeuversShotsRemaining : 0,
        criticalPrecisionHeadshotProjectiles: (
            isCriticalPrecisionBurstAttack && criticalPrecisionCritChancePerHeadshot > 0
        ) ? criticalPrecisionHeadshotProjectiles : 0,
        criticalPrecisionCritChanceBonus,
        unseenDreadInvisibilityActive: unseenDreadCritDamageBonus > 0,
        unseenDreadCritDamageBonus,
        criticalMutationBonus,
        criticalMutationPriorKills: criticalMutationBonus > 0 ? criticalMutationPriorKills : 0,
        fluxOverdriveOscillatingStatusChanceBonus,
        energyChannelNextHitBonusDamage,
        energyChannelEnergySpent: energyChannelNextHitBonusDamage > 0 ? energyChannelEnergySpent : 0,
        spontaneousSingularityDamageBonus,
        spontaneousSingularityChance,
        spontaneousSingularityExpectedExplosionShare,
        avengingTruthStoredDamage,
        avengingTruthIncomingDamageBlocked: avengingTruthStoredDamage > 0
            ? avengingTruthIncomingDamageBlocked
            : 0,
        battacorAltFireChargeCount: isBattacorAltFireAttack ? battacorAltFireChargeCount : 0,
        battacorAltFireChargeMultiplier,
        sentientBarrageEquipped,
        sentientBarrageCritChanceAndDamageBonus,
        sentientBarrageNextDischargeReady,
        vigilanteSetModCount: totalVigilanteSetModCount,
        gladiatorSetModCount: totalGladiatorSetModCount,
        sacrificialSetModCount,
        niraSetModCount: totalNiraSetModCount,
        niraSetSlamDamageBonus,
        gladiatorCritChancePerComboTier,
        vigilanteCritTierEnhancementChance,
        statusChanceFromCritChanceBonus,
        nonCriticalHitDamageProcs,
        averageCritTier,
        meleeComboMultiplier,
        meleeAttackComboDamageMultiplier,
        slamAttackDamageMultiplier,
        comboCritChancePerTier,
        meleeInitialComboPoints: initialComboCount,
        heavyAttackEfficiency,
        meleeComboPointsBeforeHeavyAttack,
        meleeComboPointsAfterHeavyAttack,
        meleeComboMultiplierAfterHeavyAttack,
        statusChance,
        statusDurationMultiplier,
        fireRate,
        burstTiming,
        fireRateLocked,
        multishotLocked,
        burstFireRate,
        magazineSize,
        ammoCostPerShot,
        chargeTimeSeconds: weapon.selectedAttackChargeAmmoPerSecond
            ? ammoCostPerShot / weapon.selectedAttackChargeAmmoPerSecond
            : null,
        initialAttackDelaySeconds,
        reloadTimeWithoutDirectHitBuff,
        reloadSpeedBonus,
        directHitReloadSpeedBonus: canUseDirectHitReloadSpeedRule ? directHitReloadSpeedBonus : 0,
        directHitReloadSpeedRule,
        reloadTime,
        firstAttackDamageMultiplier: damageRampMultipliers.firstAttack,
        freshMagazineDamageMultiplier: damageRampMultipliers.freshMagazineAverage,
        sustainedDamageMultiplier: damageRampMultipliers.sustainedAverage,
        freshMagazineCombinedDamageMultiplier:
            damageRampMultipliers.freshMagazineAverageWithMagazineBonuses,
        sustainedCombinedDamageMultiplier:
            damageRampMultipliers.sustainedAverageWithMagazineBonuses,
        magazineDutyCycle,
        ammoEfficiencyBonus,
        infiniteAmmoActive,
        multishot: moddedMultishot,
        pelletHitEstimate,
        damageWeightedMultishot,
        multishotDamageBonus,
        shotsPerMag,
        finiteShotsPerMag,
        ammoGateSatisfied,
        damageBreakdown,
        totalDamage: totalDamageOf(damageBreakdown),
        procChanceByType,
        averageProcsPerShot,
        forcedProcsPerShot,
        guaranteedForcedProcsPerShot,
        extraProcsPerShot,
        unfilteredExtraProcsPerShot,
        procRatePerSecondByType,
        expectedStacksByType,
        dotDamagePerShot,
        dotDps,
        targetStatusDamageVulnerabilityBonus,
        steadyStateTargetStatusDamageMultiplier,
        dotDamagePerShotByType,
        dotDpsByType,
        dotTickDamagePerProcByType,
        heatDotTickDamagePerProcWhenExternallyInherited,
        slashDotTickDamagePerProc,
        dotTickDamagePerProcBeforeConditionOverloadByType,
        dotTickAccumulatorDamageByType,
        heatDotAccumulatorDamagePerTickWhenExternallyInherited,
        dotDamagePerApplicationSeedByType,
        dotDamagePerApplicationAccumulatorByType,
        nightwatchNapalm,
        viralHealthDamageBonus,
        heatArmorStrip,
        corrosiveArmorStrip,
        shatteringImpactBaseArmorPerHit: activeShatteringImpactBaseArmorPerHit,
        magneticShieldDamageBonus,
        magneticBreakElectricSourceMultiplier,
        radiationAllyDamageBonus,
        coldSlow,
        coldCritDamageBonus,
        punctureEnemyDamageReduction,
        punctureCritChanceBonus,
        impactMercyThresholdBonus,
        blastStackHitDamagePerProc,
        blastStackHitDamagePerProcBeforeConditionOverload,
        blastExpectedExpiryDamagePerShot,
        blastExpiryDamagePerProc,
        gasCloudRadius,
        tauStatusVulnerability,
        aoeElementalStatusSpreadChance,
        aoeElementalStatusSpreadRadius,
        directDamagePerStatusBonus,
        conditionOverloadDamagePerStatusBonus,
        conditionOverloadApplies,
        conditionOverloadStatusTypes,
        conditionOverloadDamageMultiplier,
        intrinsicDamagePerStatusBonus,
        intrinsicDamagePerStatusMode,
        directDamageStatusTypes,
        intrinsicDamageStatusTypes,
        directDamagePerStatusMultiplier,
        damageBreakdownBeforePerStatus,
    };

    const sentientBarrageSuppressesContactExplosion = weapon.name === "Battacor" &&
        weapon.selectedAttackName === "Secondary Fire" && sentientBarrageEquipped;
    const baseLinkedSequenceRule = sentientBarrageSuppressesContactExplosion
        ? undefined
        : weapon.selectedAttackLingeringDamageRule;
    const volatileVariantDirectHitExplosion = volatileVariantInstantExplosion &&
        (weapon.name === "Sporothrix" || weapon.name === "Coda Sporothrix") &&
        weapon.selectedAttackName?.trim().toLowerCase() === "normal attack";
    const linkedSequenceRule = baseLinkedSequenceRule && volatileVariantDirectHitExplosion
        ? { ...baseLinkedSequenceRule, firstTickDelaySeconds: 0 }
        : baseLinkedSequenceRule;
    const enteredAttackDistanceMeters = Number.isFinite(conditionalState.attackFalloffDistanceMeters)
        ? Math.max(0, conditionalState.attackFalloffDistanceMeters ?? 0)
        : null;
    const linkedSequenceDistanceSatisfied = linkedSequenceRule?.minimumAttackDistanceMeters === undefined ||
        (enteredAttackDistanceMeters !== null &&
            enteredAttackDistanceMeters >= linkedSequenceRule.minimumAttackDistanceMeters);
    if (linkedSequenceRule && attackCanHitTarget && linkedSequenceDistanceSatisfied) {
        const componentIndex = weapon.attacks.findIndex((attack) =>
            attack.name.trim().toLowerCase() === linkedSequenceRule.componentAttackName.trim().toLowerCase(),
        );
        const componentAttack = weapon.attacks[componentIndex];
        if (componentAttack) {
            const componentWeapon = withSelectedAttack(weapon, componentIndex);
            const componentMods = linkedSequenceRule.ignoreMultishot
                ? mods.map((effect) => effect ? {
                    ...effect,
                    multishotBonus: 0,
                    multishotDamageBonus: 0,
                    multishotLocked: false,
                    nextMagazineMultishotPerShot: 0,
                    conditionalEffects: effect.conditionalEffects?.map((conditional) => ({
                        ...conditional,
                        stats: {
                            ...conditional.stats,
                            multishotBonus: 0,
                            multishotDamageBonus: 0,
                        },
                    })),
                } : null)
                : mods;
            if (linkedSequenceRule.ignoreMultishot) componentWeapon.multishot = 1;
            const componentOptions = linkedSequenceRule.attachedToDirectTarget
                ? {
                    ...options,
                    conditionalState: { ...conditionalState, attackFalloffDistanceMeters: 0 },
                }
                : options;
            const componentStats = calculateBuild(componentWeapon, componentMods, targetFaction, componentOptions).modded;
            const dotDamagePerApplicationByType = Object.fromEntries(
                Object.entries(componentStats.dotDamagePerShotByType).flatMap(([rawType, damagePerAttack]) => {
                    const type = rawType as StatusDamageType;
                    const applications = componentStats.averageProcsPerShot *
                        (componentStats.procChanceByType[type] ?? 0);
                    return applications > 0 ? [[type, damagePerAttack / applications]] : [];
                }),
            ) as Partial<Record<StatusDamageType, number>>;
            modded.attachedAttackDamageSequence = {
                rule: linkedSequenceRule,
                profile: {
                    damageByType: componentStats.damageBreakdownBeforePerStatus,
                    attackDamageFalloff: componentStats.attackDamageFalloff,
                    steadyStateDamageByTypePerTick: Object.fromEntries(DAMAGE_TYPES.map((type) => [
                        type,
                        componentStats.damageBreakdown[type] *
                            componentStats.damageWeightedMultishot *
                            componentStats.expectedHitDamageMultiplier,
                    ])) as Partial<Record<DamageType, number>>,
                    rawDamageByType: componentStats.rawDamageBreakdownBeforePerStatus,
                    baseDamageTotal: componentStats.baseDamageTotal,
                    expectedHitDamageMultiplier: componentStats.expectedHitDamageMultiplier,
                    critChance: componentStats.critChance,
                    critMultiplier: componentStats.critMultiplier,
                    critTierEnhancementChance: componentStats.vigilanteCritTierEnhancementChance,
                    nonCriticalHitDamageProcs: componentStats.nonCriticalHitDamageProcs,
                    hitLocation: componentStats.hitLocation,
                    expectedProjectiles: componentStats.multishot,
                    expectedDamageMultiplier: componentStats.damageWeightedMultishot,
                    statusChance: componentStats.statusChance,
                    statusProcWeightsByType: componentStats.damageBreakdownBeforePerStatus,
                    statusRollsPerAttack: componentStats.multishot * componentStats.statusChance,
                    forcedStatusApplicationsPerAttackByType:
                        componentStats.unfilteredExtraProcsPerShot as Partial<Record<StatusDamageType, number>>,
                    guaranteedForcedStatusApplicationsPerAttackByType: componentStats.guaranteedForcedProcsPerShot,
                    dotDamagePerAttackByType: componentStats.dotDamagePerShotByType,
                    dotDamagePerApplicationByType,
                    dotSeedDamagePerApplicationByType: componentStats.dotDamagePerApplicationSeedByType,
                    dotAccumulatorDamagePerApplicationByType: componentStats.dotDamagePerApplicationAccumulatorByType,
                    heatDotTickDamagePerProc: componentStats.dotTickDamagePerProcBeforeConditionOverloadByType.heat,
                    heatDotAccumulatorDamagePerTick: componentStats.dotTickAccumulatorDamageByType.heat,
                    heatDotTickDamagePerProcWhenExternallyInherited:
                        componentStats.heatDotTickDamagePerProcWhenExternallyInherited,
                    heatDotAccumulatorDamagePerTickWhenExternallyInherited:
                        componentStats.heatDotAccumulatorDamagePerTickWhenExternallyInherited,
                    blastStackHitDamagePerProc: componentStats.blastStackHitDamagePerProc,
                    blastStackHitDamagePerProcBeforeConditionOverload:
                        componentStats.blastStackHitDamagePerProcBeforeConditionOverload,
                    blastExpectedExpiryDamagePerShot: componentStats.blastExpectedExpiryDamagePerShot,
                    statusDurationMultiplier: componentStats.statusDurationMultiplier,
                    directDamagePerStatusBonus: componentStats.directDamagePerStatusBonus,
                    conditionOverloadDamagePerStatusBonus: componentStats.conditionOverloadApplies
                        ? componentStats.conditionOverloadDamagePerStatusBonus
                        : 0,
                    conditionOverloadApplies: componentStats.conditionOverloadApplies,
                    intrinsicDamagePerStatusBonus: componentStats.intrinsicDamagePerStatusBonus,
                    intrinsicDamagePerStatusMode: componentStats.intrinsicDamagePerStatusMode,
                    totalDamageBonus: componentStats.totalDamageBonus,
                    uniqueStatusProcsPerAttack: componentWeapon.uniqueStatusProcs ?? [],
                    // The fast optimizer disables per-tick DoT details. Preserve
                    // the already-computed steady-state per-shot DoT contribution
                    // so linked AoE components still score status damage there.
                    steadyStateDotDamageByTypePerTick: Object.fromEntries(STATUS_DAMAGE_TYPES.map((type) => [
                        type,
                        componentStats.fireRate > 0
                            ? (componentStats.dotDpsByType[type] ?? 0) / componentStats.fireRate
                            : 0,
                    ])) as Partial<Record<StatusDamageType, number>>,
                },
            };
        }
    }

    const burstDPS = options.includeDpsSummaries !== false && ammoGateSatisfied
        ? averageShotDamage * burstFireRate * damageRampMultipliers.freshMagazineAverageWithMagazineBonuses
        : 0;
    const hasActiveBurstOnlyDamageSnapshot = modded.strainInfectionCritDamageBonus > 0 ||
        modded.strainFeverDamageBonus > 0 ||
        modded.dreadfulKillshotBonus > 0 ||
        modded.necrophagicVigorBonus > 0 ||
        modded.deadlyManeuversHeadshotCritChanceBonus > 0 ||
        modded.criticalPrecisionCritChanceBonus > 0 ||
        modded.unseenDreadCritDamageBonus > 0 ||
        modded.criticalMutationBonus > 0 ||
        modded.fluxOverdriveOscillatingStatusChanceBonus > 0;
    const hasActiveBattacorAltFireSnapshot = isBattacorAltFireAttack && battacorAltFireChargeCount > 0;
    const sustainedSnapshotFreeDps = options.includeDpsSummaries !== false &&
        (hasActiveBurstOnlyDamageSnapshot || hasActiveBattacorAltFireSnapshot)
        ? calculateBuild(weapon, mods, targetFaction, {
            ...options,
            conditionalState: withoutBurstOnlyConditionalAssumptions(conditionalState),
        }).sustainedDPS
        : undefined;
    const sustainedDPS = options.includeDpsSummaries !== false && ammoGateSatisfied
        ? sustainedSnapshotFreeDps ??
            averageShotDamageWithoutDeadlyManeuvers * fireRate * magazineDutyCycle *
                damageRampMultipliers.sustainedAverageWithMagazineBonuses
        : 0;

    return { modded, burstDPS, sustainedDPS };
}

/** Build stats for a finite encounter, excluding weak-point triggers until their hit history is simulated. */
export function calculateBuildForExpectedEncounter(
    weapon: WeaponEntry,
    mods: (ModEffect | null)[],
    targetFaction = "",
    options: DamageCalculationOptions = {},
): DamageMetrics {
    const finiteOptions: DamageCalculationOptions = {
        ...options,
        conditionalState: withoutBurstOnlyConditionalAssumptions(options.conditionalState),
    };
    const finiteEffects = mods.map((effect) => {
        if (!effect?.conditionalEffects?.length) return effect;
        return {
            ...effect,
            // The realistic estimator below is a steady-state mean, not a
            // finite timeline. Do not grant these stacks from t=0 in Expected
            // TTK or fixed-window scoring until weak-point trigger history is
            // represented in the encounter simulator.
            conditionalEffects: effect.conditionalEffects.filter((conditional) =>
                conditional.trigger !== "onWeakPointHit" && conditional.trigger !== "onWeakPointKill",
            ),
        };
    });
    const selectedState = calculateBuild(weapon, finiteEffects, targetFaction, {
        ...finiteOptions,
        includeTimedConditionalHitStackDetails: true,
    });
    const timedStacks = selectedState.modded.timedConditionalDamageStacks;
    if (timedStacks.length === 0) return selectedState;

    const effectsWithoutTimedStackDamage = finiteEffects.map((effect) => {
        if (!effect?.conditionalEffects?.length) return effect;
        return {
            ...effect,
            conditionalEffects: effect.conditionalEffects.filter((conditional) =>
                conditional.trigger !== "onNonCriticalNoStatusHit" || !(conditional.stats.damageBonus ?? 0),
            ),
        };
    });
    const baseline = calculateBuild(weapon, effectsWithoutTimedStackDamage, targetFaction, finiteOptions);
    return {
        ...baseline,
        modded: {
            ...baseline.modded,
            timedConditionalDamageStacks: timedStacks,
        },
    };
}

/**
 * Finite-encounter average DPS for independent Slash/Toxin proc instances.
 * The per-proc tick damage is recovered from the calculator's already-resolved
 * DoT output, then each periodic tick is counted against the encounter horizon.
 * Proc arrivals follow an even cadence; grouped Heat/Electricity/Gas are not
 * represented by this helper because their tick accumulator consolidates seeds.
 */
export function estimateFiniteIndependentDotDps(
    modded: ModdedWeaponStats,
    type: "slash" | "toxin",
    encounterDurationSeconds: number,
): number {
    if (!Number.isFinite(encounterDurationSeconds) || encounterDurationSeconds <= 0) return 0;
    const fireRate = Math.max(0, modded.fireRate);
    const procRate = Math.max(0, modded.procRatePerSecondByType[type] ?? 0);
    if (fireRate <= 0 || procRate <= 0) return 0;

    const expectedProcsPerShot = procRate / fireRate;
    const statusDuration = STATUS_EFFECT_RULES[type].durationSeconds * modded.statusDurationMultiplier;
    const ticksPerProc = countStatusDamageTicks(type, statusDuration);
    const singleShotDotDamage = modded.dotDamagePerShotByType[type] ?? 0;
    if (expectedProcsPerShot <= 0 || ticksPerProc <= 0 || singleShotDotDamage <= 0) return 0;

    const damagePerTick = singleShotDotDamage / (expectedProcsPerShot * ticksPerProc);
    const finiteTicks = countFiniteEncounterStatusTicks(
        type,
        statusDuration,
        encounterDurationSeconds,
        fireRate,
    );
    return (damagePerTick * expectedProcsPerShot * finiteTicks) / encounterDurationSeconds;
}

export type {
    AttachedAttackTickProfile,
    DirectHitReloadSpeedRule,
    ModdedWeaponStats,
    TimedConditionalDamageStack,
    DamageMetrics,
    MeleeAverageDpsParameters,
    MeleeAverageDpsResult,
    DamageCalculationOptions,
    HitLocationDamageProfile,
    ConditionalState,
    PelletHitEstimate,
    AttackDamageFalloffResult,
    HitDamageMultiplierOutcome,
    ConditionalStackEstimationContext,
} from "./damageCalcTypes";
export {
    normalizeOverpressuredRoundsSpreadSnapshot,
    estimatePelletHits,
    hasAccuracyAffectingPelletEffect,
    MAX_STRAIN_INFECTION_CYSTS,
    normalizeStrainInfectionCystCount,
    normalizeDreadfulKillshotCurrentHealth,
    MAX_NECROPHAGIC_VIGOR_HEALTH_DRAIN,
    normalizeNecrophagicVigorHealthDrained,
    necrophagicVigorBonusFromHealthDrained,
    normalizeDeadlyManeuversShotsRemaining,
    MAX_CRITICAL_PRECISION_HEADSHOT_PROJECTILES,
    normalizeCriticalPrecisionHeadshotProjectiles,
    MAX_CRITICAL_MUTATION_PRIOR_KILLS,
    normalizeCriticalMutationPriorKills,
    MAX_FLUX_OVERDRIVE_OSCILLATING_STATUS_CHANCE_PERCENT,
    normalizeFluxOverdriveOscillatingStatusChancePercent,
    MAX_ENERGY_CHANNEL_ENERGY_SPENT,
    normalizeEnergyChannelEnergySpent,
    calculateEnergyChannelNextHitBonusDamage,
    normalizeAvengingTruthIncomingDamageBlocked,
    calculateAvengingTruthStoredDamage,
    MAX_BATTACOR_ALT_FIRE_CHARGES,
    normalizeBattacorAltFireChargeCount,
    dreadfulKillshotBonusFromCurrentHealth,
    withoutBurstOnlyConditionalAssumptions,
    DEFAULT_CONDITIONAL_STATE,
    estimateConditionalUptime,
    estimateNonCriticalNoStatusHitGroupProbability,
    estimateDeterministicKillStackCount,
    estimateConditionalStackFactor,
} from "./damageCalcConditionals";
export {
    getHitDamageMultiplierOutcomes,
    avgCritMultiplier,
    avgHitDamageMultiplier,
    getHitLocationDotDamageMultiplier,
    calculateMeleeAverageDps,
} from "./damageCalcHitMath";
