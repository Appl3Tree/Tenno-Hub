// src/domain/logic/damageCalc.ts
// Damage + status calculations for the mod builder / optimizer.

import type { IntrinsicDamagePerStatusMode, WeaponAttackDamageFalloff, WeaponAttackLingeringDamageRule, WeaponAttackMaximumRangeBehavior, WeaponAttackPelletSpreadCone, WeaponEntry, WeaponForcedProcType, WeaponUniqueStatusType } from "../catalog/weaponCatalog";
import {
    clampMeleeComboMultiplier,
    getHeavyAttackRetainedComboPoints,
    getMeleeComboPointsAtTier,
    getMeleeInnateInitialComboPoints,
    getInitialMeleeComboMultiplier,
    isBurstTriggerType,
    usesMeleeDamageModel,
    withSelectedAttack,
} from "../catalog/weaponRules";
import type { ConditionalEffect, ModEffect, NonCriticalHitDamageProc, PrimaryDamageElement } from "../catalog/modCatalog";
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
import { getSentientIncisionDamageType, type SentientIncisionDamageType } from "./sentientIncision";
import {
    getAutoSpoolMagazineAttackCount,
    getFullySpooledMagazineAttackCount,
} from "./weaponAutoSpool";
import {
    filterExternalStatusTypesForTarget,
    isUniqueStatusType,
    unionUniqueStatusTypes,
    type ExternalStatusType,
} from "./uniqueStatusRules";

type DamageKey = DamageType;

const EMPTY_EXTERNAL_STATUS_TYPE_SET: ReadonlySet<ExternalStatusType> = new Set();
const EMPTY_WEAPON_UNIQUE_STATUS_TYPES: readonly WeaponUniqueStatusType[] = [];
const MAX_EXACT_NONCRITICAL_PROC_OUTCOMES = 4_096;

const DAMAGE_KEYS: DamageKey[] = [...DAMAGE_TYPES];

// Preserve the Wiki's HCET order for innate primary elements. For Kuva/Tenet
// weapons this places the earlier of the weapon and progenitor elements
// second-to-last, with the later HCET element last in the combination queue.
// https://wiki.warframe.com/w/Damage
const PRIMARY_ELEMENT_ORDER: readonly PrimaryDamageElement[] = ["heat", "cold", "electricity", "toxin"];
const PRIMARY_ELEMENTS: DamageKey[] = [...PRIMARY_ELEMENT_ORDER];
const NORMALIZED_PRIMARY_ELEMENT_ORDER_CACHE = new WeakMap<
    readonly PrimaryDamageElement[],
    readonly PrimaryDamageElement[]
>();

function getNormalizedPrimaryElementOrder(
    preferredOrder: readonly PrimaryDamageElement[] | undefined,
): readonly PrimaryDamageElement[] {
    if (!preferredOrder?.length) return PRIMARY_ELEMENT_ORDER;
    const cacheable = Object.isFrozen(preferredOrder);
    const cached = cacheable ? NORMALIZED_PRIMARY_ELEMENT_ORDER_CACHE.get(preferredOrder) : undefined;
    if (cached) return cached;

    const seen = new Set<PrimaryDamageElement>();
    const normalized: PrimaryDamageElement[] = [];
    for (const type of preferredOrder) {
        if (seen.has(type)) continue;
        seen.add(type);
        normalized.push(type);
    }
    for (const type of PRIMARY_ELEMENT_ORDER) {
        if (seen.has(type)) continue;
        seen.add(type);
        normalized.push(type);
    }

    const result = Object.freeze(normalized);
    if (cacheable) NORMALIZED_PRIMARY_ELEMENT_ORDER_CACHE.set(preferredOrder, result);
    return result;
}

type MaximumEffectNumberKey =
    | "fluxOverdriveMaxOscillatingStatusChanceBonus"
    | "spontaneousSingularityDamageBonus"
    | "spontaneousSingularityChance"
    | "energyChannelBonusDamagePerEnergy"
    | "energyChannelMaximumBonusDamage"
    | "avengingTruthDamageAbsorptionFraction";

function getMaximumEffectNumber(
    effects: readonly (ModEffect | null)[],
    key: MaximumEffectNumberKey,
): number {
    let maximum = 0;
    for (const effect of effects) {
        maximum = Math.max(maximum, effect?.[key] ?? 0);
    }
    return maximum;
}

const COMBINED_ELEMENTS: Record<string, DamageKey> = {
    "cold+electricity": "magnetic",
    "electricity+cold": "magnetic",
    "heat+cold": "blast",
    "cold+heat": "blast",
    "heat+electricity": "radiation",
    "electricity+heat": "radiation",
    "heat+toxin": "gas",
    "toxin+heat": "gas",
    "cold+toxin": "viral",
    "toxin+cold": "viral",
    "electricity+toxin": "corrosive",
    "toxin+electricity": "corrosive",
};

const SEMI_AUTOMATIC_FIRE_RATE_CAP = 10;

function isSemiAutomaticTrigger(trigger: string): boolean {
    return /^(?:semi|semi[- ]?auto)$/i.test(trigger.trim());
}

function isBowWeapon(weapon: WeaponEntry): boolean {
    return weapon.weaponType.trim().toLowerCase() === "bow";
}

function moddedChargeTimeSeconds(weapon: WeaponEntry, rateBonus: number, chargeRateBonus = 0): number {
    if (weapon.trigger !== "Charge" || weapon.chargeTime === null || weapon.chargeTime <= 0) return 0;
    const applicableFireRateBonus = weapon.selectedAttackChargeTimeAffectedByFireRate === false ? 0 : rateBonus;
    return weapon.chargeTime / Math.max(0.1, 1 + applicableFireRateBonus + chargeRateBonus);
}

/** Resolve burst timing from the same rate modifiers used for the displayed fire rate. */
function getModdedBurstTiming(weapon: WeaponEntry, rateBonus: number) {
    const { burstCount, burstCycleRate, burstDelay } = weapon;
    if (!isBurstTriggerType(weapon.trigger) || burstCount === undefined || burstCount <= 1 ||
        burstCycleRate === undefined || burstCycleRate <= 0 || burstDelay === undefined || burstDelay < 0) return undefined;
    const rateScale = 1 + rateBonus;
    return {
        burstCount,
        burstCycleRate: Math.max(0.05, burstCycleRate * rateScale),
        burstDelaySeconds: burstDelay / Math.max(1, rateScale),
    };
}

function effectiveFireRate(
    weapon: WeaponEntry,
    rateBonus: number,
    ammoCostPerShot = weapon.ammoCostPerShot,
    reloadTime = weapon.reloadTime,
    includeBowReload = true,
    chargeRateBonus = 0,
): number {
    const rateScale = 1 + rateBonus;
    const rawFireRate = Math.max(0.05, weapon.fireRate * rateScale);
    if (
        weapon.selectedAttackChargeAmmoPerSecond !== undefined &&
        weapon.selectedAttackChargeAmmoPerSecond > 0 &&
        weapon.selectedAttackChargeDamageBaseAmmoCost !== undefined
    ) {
        const ammoChargeTime = Math.max(0.0001, ammoCostPerShot) / weapon.selectedAttackChargeAmmoPerSecond;
        return 1 / Math.max(1 / rawFireRate, ammoChargeTime);
    }
    const burstTiming = getModdedBurstTiming(weapon, rateBonus);
    if (burstTiming) {
        return burstTiming.burstCount / (
            1 / burstTiming.burstCycleRate + (burstTiming.burstCount - 1) * burstTiming.burstDelaySeconds
        );
    }
    if (isBowWeapon(weapon)) {
        // Bow fire rate is charge time plus the post-shot reload delay.
        // Modes that ignore reload use charge cadence alone.
        const chargeTime = moddedChargeTimeSeconds(weapon, rateBonus, chargeRateBonus);
        const firingCycle = chargeTime + (includeBowReload ? Math.max(0, reloadTime) : 0);
        return firingCycle > 0 ? 1 / Math.max(0.05, firingCycle) : rawFireRate;
    }
    if (weapon.trigger === "Charge" && weapon.chargeTime !== null && weapon.chargeTime > 0) {
        const moddedChargeTime = moddedChargeTimeSeconds(weapon, rateBonus, chargeRateBonus);
        return 1 / (moddedChargeTime + 1 / Math.max(0.0001, rawFireRate));
    }
    // The Wiki caps manual Semi-Auto weapons at 10 trigger pulls per second.
    // Duplex and Held use their modded rate; this assumes perfect input cadence
    // for manual triggers and a fully spooled rate for Auto-Spool weapons.
    if (isSemiAutomaticTrigger(weapon.trigger)) {
        return Math.min(SEMI_AUTOMATIC_FIRE_RATE_CAP, rawFireRate);
    }

    // Auto, Duplex, Held, and Auto-Spool use modded fire rate. Other unmodeled
    // trigger details remain approximations until the catalog carries per-mode mechanics.
    return rawFireRate;
}

function effectiveBurstFireRate(
    weapon: WeaponEntry,
    rateBonus: number,
    reloadTime: number,
    includeBowReload: boolean,
    effectiveRate: number,
    chargeRateBonus = 0,
): number {
    if (!isBowWeapon(weapon)) return effectiveRate;
    const chargeTime = moddedChargeTimeSeconds(weapon, rateBonus, chargeRateBonus);
    if (chargeTime > 0) return 1 / Math.max(0.05, chargeTime);
    return includeBowReload && reloadTime > 0
        ? 1 / Math.max(0.05, reloadTime)
        : Math.max(0.05, weapon.fireRate * (1 + rateBonus));
}

export interface AttachedAttackTickProfile {
    damageByType: Partial<Record<DamageType, number>>;
    /** Attack-specific range/falloff assumptions used for this linked component. */
    attackDamageFalloff?: AttackDamageFalloffResult | null;
    /** Expected per-tick direct damage by type, including steady-state crit and projectile count, for fast scoring. */
    steadyStateDamageByTypePerTick?: Partial<Record<DamageType, number>>;
    rawDamageByType: Partial<Record<DamageType, number>>;
    baseDamageTotal: number;
    expectedHitDamageMultiplier: number;
    critChance: number;
    critMultiplier: number;
    critTierEnhancementChance: number;
    nonCriticalHitDamageProcs?: NonCriticalHitDamageProc[];
    hitLocation: HitLocationDamageProfile;
    expectedProjectiles: number;
    expectedDamageMultiplier: number;
    /** Final Status Chance per linked-component projectile after component-specific effects. */
    statusChance?: number;
    statusProcWeightsByType: Partial<Record<StatusDamageType, number>>;
    statusRollsPerAttack: number;
    forcedStatusApplicationsPerAttackByType: Partial<Record<StatusDamageType, number>>;
    guaranteedForcedStatusApplicationsPerAttackByType?: Partial<Record<StatusDamageType, number>>;
    dotDamagePerAttackByType: Partial<Record<StatusDamageType, number>>;
    /** Full-lifetime status damage seeded by one linked component tick. */
    steadyStateDotDamageByTypePerTick?: Partial<Record<StatusDamageType, number>>;
    dotDamagePerApplicationByType: Partial<Record<StatusDamageType, number>>;
    dotSeedDamagePerApplicationByType: Partial<Record<StatusDamageType, number>>;
    dotAccumulatorDamagePerApplicationByType: Partial<Record<StatusDamageType, number>>;
    heatDotTickDamagePerProc?: number;
    heatDotAccumulatorDamagePerTick?: number;
    heatDotTickDamagePerProcWhenExternallyInherited?: number;
    heatDotAccumulatorDamagePerTickWhenExternallyInherited?: number;
    blastStackHitDamagePerProc?: number;
    blastStackHitDamagePerProcBeforeConditionOverload?: number;
    blastExpectedExpiryDamagePerShot: number;
    statusDurationMultiplier: number;
    directDamagePerStatusBonus: number;
    conditionOverloadDamagePerStatusBonus: number;
    conditionOverloadApplies: boolean;
    intrinsicDamagePerStatusBonus: number;
    intrinsicDamagePerStatusMode: "additiveBase" | "multiplicativeBase";
    totalDamageBonus: number;
    uniqueStatusProcsPerAttack: readonly WeaponUniqueStatusType[];
}

/** A direct hit refreshes a reload-speed buff that can shorten later reloads in an encounter. */
export interface DirectHitReloadSpeedRule {
    durationSeconds: number;
    /** Reload time while the buff is active, including other equipped reload-speed bonuses. */
    reloadDurationSeconds: number;
}

export interface ModdedWeaponStats {
    rawDamageBreakdown: Record<DamageKey, number>;
    /** Raw channel contributions before dynamic Condition Overload/direct per-status bonuses. */
    rawDamageBreakdownBeforePerStatus: Record<DamageKey, number>;
    /** Base physical damage conversion selected by a compatible mod, when present. */
    physicalDamageConversion: ModEffect["physicalDamageConversion"] | null;
    /** Primary elemental damage conversion selected by a Beast Claw mod, when present. */
    elementalDamageConversion: ModEffect["elementalDamageConversion"] | null;
    /** Target-selected Sentient Incision channel; null when unsupported or excluded on Slam attacks. */
    sentientIncisionDamageType: SentientIncisionDamageType | null;
    /** Rank-summed adaptive bonus applied as an isolated direct-damage channel. */
    sentientIncisionDamageBonus: number;
    /** Source-listed selected-attack falloff and range metadata used by this score. */
    attackDamageFalloff: AttackDamageFalloffResult | null;
    /** Unmodded, charge- and active-combo-adjusted base damage used as the Damage 3.0 quantization scale. */
    baseDamageTotal: number;
    arsenalDamage: number;
    /** Additional damage fraction from a source effect that buffs one hit per attack. */
    singleProjectileDamageBonus: number;
    /** Rank threshold of the selected one-hit distance bonus; zero when none is equipped. */
    singleProjectileDamageMinDistanceMeters: number;
    /**
     * Sum of all additive damage bonuses applied to base damage (e.g. Serration, Pressure Point,
     * conditional bonuses). Used by the optimizer to correctly apply Condition Overload and
     * Galvanized Aptitude as additive within this bracket rather than as a separate multiplier.
     */
    totalDamageBonus: number;
    /** Tennokai-only bonuses applied to the current active Heavy Attack event. */
    tennokaiAttackActive: boolean;
    tennokaiAttackProbability: number;
    tennokaiKillChainActive: boolean;
    tennokaiDamageBonus: number;
    tennokaiChainedDamageBonus: number;
    tennokaiCritDamageBonus: number;
    tennokaiStatusChanceBonus: number;
    /** Target-matched faction damage bonus fraction, e.g. 0.3 for ×1.3. */
    factionDamageBonus: number;
    /** Timed hit-triggered damage stacks that the finite encounter can ramp from their selected initial state. */
    timedConditionalDamageStacks: TimedConditionalDamageStack[];
    averageShotDamage: number;
    /** Expected per-projectile multiplier after hit location, critical tiers, and supported noncritical-hit procs. */
    expectedHitDamageMultiplier: number;
    /** Hit-location assumptions and static head/body modifiers used for this calculation. */
    hitLocation: HitLocationDamageProfile;
    headshotMultiplierBonus: number;
    bodyshotDamageBonus: number;
    /** Additive multiplicative bonus for the first ammo-consuming shot after each magazine reload. */
    firstShotMagazineDamageBonus: number;
    firstShotMagazineDamageMultiplier: number;
    /** One-hit bonus for the final ammo-consuming attack in an eligible magazine. */
    lastShotMagazineDamageBonus: number;
    /** Aggregate attack multiplier on the final shot, allocating the bonus to one hit among multishot. */
    lastShotMagazineDamageMultiplier: number;
    /** Rank-summed last-shot bonus requested by selected mods, even if inactive for this attack. */
    lastShotMagazineRequestedDamageBonus: number;
    /** Active permanent base-armor removal per hit for a supported Shattering Impact attack. */
    shatteringImpactBaseArmorPerHit: number;
    /** Why the selected last-shot bonus is inactive, when one is present. */
    lastShotMagazineInactiveReason:
        | "base-magazine-under-six"
        | "continuous-weapon"
        | "unmodeled-reload-grenade"
        | "incarnon-attack"
        | "exalted-weapon"
        | "infinite-ammo"
        | "one-attack-per-magazine"
        | null;
    /** Average direct damage multiplier over a magazine after first- and last-shot bonuses. */
    magazineAverageDamageMultiplier: number;
    quantizedBaseCritMultiplier: number;
    critChance: number;
    critMultiplier: number;
    /** Relative Critical Damage bonus from selected Strain Infection rank × assumed impact cysts. */
    strainInfectionCritDamageBonus: number;
    /** Additive Damage bonus from Strain Fever rank × assumed impact cysts on Helminth Claws. */
    strainFeverDamageBonus: number;
    /** Cyst count used by this one-hit stat view, normalized to 0–8. */
    strainInfectionCystsAtImpact: number;
    /** Additive Damage and Status Chance assumed from Dreadful Killshot in a Basmu Burst snapshot. */
    dreadfulKillshotBonus: number;
    /** Current Warframe Health snapshot supplied for Dreadful Killshot, normalized to a nonnegative integer. */
    dreadfulKillshotCurrentHealth: number;
    /** Additive Critical Chance and Damage snapshot from a prior Hema reload. */
    necrophagicVigorBonus: number;
    /** Health assumed drained by that prior reload, normalized to 0–720. */
    necrophagicVigorHealthDrained: number;
    /** Active Deadly Maneuvers headshot Critical Chance bonus on Magnus/Magnus Prime. */
    deadlyManeuversHeadshotCritChanceBonus: number;
    /** Remaining buffed shots represented by this Burst snapshot (0–2). */
    deadlyManeuversShotsRemaining: number;
    /** Critical Precision Burst snapshot's prior headshot-projectile count (0–200). */
    criticalPrecisionHeadshotProjectiles: number;
    /** Base Critical Chance bonus from Critical Precision, capped at +500%. */
    criticalPrecisionCritChanceBonus: number;
    /** Whether Dread's Unseen Dread invisibility snapshot is active for Burst. */
    unseenDreadInvisibilityActive: boolean;
    /** Additive Critical Damage bonus from Unseen Dread while Dread is invisible. */
    unseenDreadCritDamageBonus: number;
    /** Combined Critical Chance and Critical Damage bonus from Critical Mutation's Burst snapshot. */
    criticalMutationBonus: number;
    /** Prior kills represented by Critical Mutation's current Burst snapshot. */
    criticalMutationPriorKills: number;
    /** Active Flux Overdrive oscillating Status Chance multiplier from a bounded Burst snapshot. */
    fluxOverdriveOscillatingStatusChanceBonus: number;
    /** Raw Energy Channel bonus for one direct next-hit Burst snapshot; kept outside damage-type totals. */
    energyChannelNextHitBonusDamage: number;
    /** Energy assumed spent before the next successful melee strike (0–100). */
    energyChannelEnergySpent: number;
    /** Active Spontaneous Singularity Bonus Damage for its dedicated Simulor impact row. */
    spontaneousSingularityDamageBonus: number;
    /** Rank chance that a Spontaneous Singularity orb creates a singularity instead of exploding. */
    spontaneousSingularityChance: number;
    /** Expected share of impact orbs that explode; only populated for the dedicated attack row. */
    spontaneousSingularityExpectedExplosionShare: number;
    /** Raw Avenging Truth bonus from assumed blocked incoming damage for one Heavy Attack Burst snapshot. */
    avengingTruthStoredDamage: number;
    /** Incoming damage before the selected rank's Avenging Truth absorption fraction (Burst snapshot only). */
    avengingTruthIncomingDamageBlocked: number;
    /** Current Battacor Alt-Fire charges represented by a direct Burst snapshot (0–3). */
    battacorAltFireChargeCount: number;
    /** Multiplicative damage factor from the represented Battacor charge count (1 for other attacks). */
    battacorAltFireChargeMultiplier: number;
    /** Whether Sentient Barrage is present and removes the Alt-Fire contact explosion. */
    sentientBarrageEquipped: boolean;
    /** Sentient Barrage's active next-discharge bonus to base Critical Chance and Damage. */
    sentientBarrageCritChanceAndDamageBonus: number;
    /** Whether the current Sentient Barrage ready snapshot is being applied. */
    sentientBarrageNextDischargeReady: boolean;
    /** Count of selected and external Vigilante pieces, capped at six. */
    vigilanteSetModCount: number;
    /** Count of selected and external Gladiator pieces, capped at six. */
    gladiatorSetModCount: number;
    /** Count of selected Sacrificial pieces, capped at the two-piece set size. */
    sacrificialSetModCount: number;
    /** Count of selected and external Nira pieces, capped at the three-piece set size. */
    niraSetModCount: number;
    /** Additive Nira Slam Damage bonus active for the selected melee slam attack. */
    niraSetSlamDamageBonus: number;
    /** Relative melee crit chance per combo tier above 1x contributed by Gladiator. */
    gladiatorCritChancePerComboTier: number;
    /** Chance to upgrade a landed crit by one tier; only active for Primary weapons. */
    vigilanteCritTierEnhancementChance: number;
    /** Base Status Chance percentage points added by a current-Critical-Chance-scaled weapon perk. */
    statusChanceFromCritChanceBonus: number;
    nonCriticalHitDamageProcs?: NonCriticalHitDamageProc[];
    averageCritTier: number;
    meleeComboMultiplier: number;
    /** Combo multiplier applied to this selected heavy melee attack, or 1 for other attacks. */
    meleeAttackComboDamageMultiplier: number;
    /** Multiplicative Slam Damage bonus applied to the selected eligible slam attack, or 1 otherwise. */
    slamAttackDamageMultiplier: number;
    /** Critical chance added per active combo tier by combo-scaled effects. */
    comboCritChancePerTier: number;
    /** Initial Combo points available to rebuild after Heavy Attacks. */
    meleeInitialComboPoints: number;
    /** Modded Heavy Attack Efficiency after the current 90% game cap. */
    heavyAttackEfficiency: number;
    /** Combo points represented by the active tier before a selected heavy attack. */
    meleeComboPointsBeforeHeavyAttack: number;
    /** Estimated points retained by Heavy Attack Efficiency after one selected heavy attack. */
    meleeComboPointsAfterHeavyAttack: number;
    /** Combo tier derived from the estimated post-heavy retained points. */
    meleeComboMultiplierAfterHeavyAttack: number;
    statusChance: number;
    statusDurationMultiplier: number;
    /** Effective repeating attack rate, including charge and reload cadence where applicable. */
    fireRate: number;
    /** Modded event timing for burst triggers. */
    burstTiming?: ReturnType<typeof getModdedBurstTiming>;
    /** True when an equipped Cannonade mod disables ranged Fire Rate modifiers. */
    fireRateLocked: boolean;
    /** True when the weapon or a selected mod prevents Multishot modifiers. */
    multishotLocked: boolean;
    /** Fresh-magazine rate; charged bows exclude the post-shot reload interval. */
    burstFireRate: number;
    magazineSize: number;
    ammoCostPerShot: number;
    /** Charge duration implied by selected ammo amount and fixed weapon charge rate. */
    chargeTimeSeconds: number | null;
    /** Source-backed startup charge before the first finite attack, assuming an uncharged start. */
    initialAttackDelaySeconds: number;
    /** Reload time from passive and averaged conditional mods, before direct-hit refresh buffs. */
    reloadTimeWithoutDirectHitBuff: number;
    /** Aggregate static/averaged Reload Speed bonus used to derive encounter reload times. */
    reloadSpeedBonus: number;
    /** Direct-hit reload buff, available only on the supported Tonkor Grenade Impact row. */
    directHitReloadSpeedBonus: number;
    directHitReloadSpeedRule?: DirectHitReloadSpeedRule;
    reloadTime: number;
    /** Attack-timed multipliers for weapons whose damage ramps while firing. */
    firstAttackDamageMultiplier: number;
    freshMagazineDamageMultiplier: number;
    sustainedDamageMultiplier: number;
    /** Combined per-shot average, preserving interaction between damage ramp and first/last-shot bonuses. */
    freshMagazineCombinedDamageMultiplier: number;
    sustainedCombinedDamageMultiplier: number;
    /** Magazine firing-time share of a repeating fire/reload cycle. */
    magazineDutyCycle: number;
    /** Additive ammo efficiency after the ordinary 75% upper cap. Transformed Incarnons ignore it. */
    ammoEfficiencyBonus: number;
    /** True when the selected scenario assumes Perigale's Gale Force infinite-ammo buff is maintained. */
    infiniteAmmoActive: boolean;
    /** Expected projectile count used for independent crit/status rolls. */
    multishot: number;
    /** Experimental source-cone estimate when target radius and attack distance are both supplied. */
    pelletHitEstimate: PelletHitEstimate | null;
    /** Expected damage multiplier after unique bonuses to extra projectiles. */
    damageWeightedMultishot: number;
    /** Additive unique bonus applied only to projectiles beyond base multishot. */
    multishotDamageBonus: number;
    /** Magazine attack count for the selected fully-spooled attack profile. */
    shotsPerMag: number;
    /** Fresh-magazine attack count for finite attack sequences such as Auto-Spool. */
    finiteShotsPerMag: number;
    /** Whether the selected attack's source-backed loaded-ammo gate is met. */
    ammoGateSatisfied: boolean;
    damageBreakdown: Record<DamageKey, number>;
    totalDamage: number;
    procChanceByType: Partial<Record<DamageKey, number>>;
    averageProcsPerShot: number;
    forcedProcsPerShot: Partial<Record<DamageKey, number>>;
    /** Guaranteed catalog procs, excluding expected conditional and random extras. */
    guaranteedForcedProcsPerShot: Partial<Record<StatusDamageType, number>>;
    extraProcsPerShot: Partial<Record<DamageKey, number>>;
    /** Forced/status-triggered applications before target immunities are applied. */
    unfilteredExtraProcsPerShot: Partial<Record<DamageKey, number>>;
    procRatePerSecondByType: Partial<Record<DamageKey, number>>;
    expectedStacksByType: Partial<Record<DamageKey, number>>;
    dotDamagePerShot: number;
    dotDps: number;
    /** Rank-summed target-side vulnerability from effects such as Burning Hate. */
    targetStatusDamageVulnerabilityBonus: number;
    /** Steady-state multiplier used by DoT proxy objectives after a modeled trigger is reachable. */
    steadyStateTargetStatusDamageMultiplier: number;
    dotDamagePerShotByType: Partial<Record<DamageKey, number>>;
    dotDpsByType: Partial<Record<DamageKey, number>>;
    /** Per-proc DoT tick contribution before the grouped +1 accumulator. */
    dotTickDamagePerProcByType: Partial<Record<DamageKey, number>>;
    /** Heat proc seed tick when an external first Heat source supplies inherited bonuses. */
    heatDotTickDamagePerProcWhenExternallyInherited: number;
    /** One Slash DoT tick for a forced proc, independent of the weapon's Slash status weight. */
    slashDotTickDamagePerProc: number;
    /** Proc-seed tick before the steady-state Condition Overload mean-field bonus. */
    dotTickDamagePerProcBeforeConditionOverloadByType: Partial<Record<DamageKey, number>>;
    /** Group accumulator contribution for each active consolidated DoT tick. */
    dotTickAccumulatorDamageByType: Partial<Record<DamageKey, number>>;
    /** Heat +1 accumulator tick under the external first Heat source's inherited bonuses. */
    heatDotAccumulatorDamagePerTickWhenExternallyInherited: number;
    /** Full-lifetime seed damage from one DoT application before Condition Overload. */
    dotDamagePerApplicationSeedByType: Partial<Record<DamageKey, number>>;
    /** Full-lifetime grouped accumulator share per DoT application, never scaled by Condition Overload. */
    dotDamagePerApplicationAccumulatorByType: Partial<Record<DamageKey, number>>;
    /** Wiki-backed Nightwatch Napalm tick and its independently rolled Heat status effects. */
    nightwatchNapalm?: {
        directDamagePerProjectilePerTick: number;
        directDamagePerSecond: number;
        heatProcChancePerTick: number;
        heatStatusDurationSeconds: number;
        heatDotDamagePerProcPerTick: number;
        heatDotAccumulatorDamagePerTick: number;
        heatDotDamagePerProcPerTickWhenExternallyInherited: number;
        heatDotAccumulatorDamagePerTickWhenExternallyInherited: number;
        heatStatusDamagePerSecond: number;
    };
    /** Time-resolved linked damage from an attached attack component, if source-backed. */
    attachedAttackDamageSequence?: {
        rule: WeaponAttackLingeringDamageRule;
        profile: AttachedAttackTickProfile;
    };
    viralHealthDamageBonus: number;
    heatArmorStrip: number;
    corrosiveArmorStrip: number;
    magneticShieldDamageBonus: number;
    /** Source-side multiplier for the forced Electricity DoT from Magnetic breaking a defense pool. */
    magneticBreakElectricSourceMultiplier: number;
    radiationAllyDamageBonus: number;
    coldSlow: number;
    coldCritDamageBonus: number;
    punctureEnemyDamageReduction: number;
    punctureCritChanceBonus: number;
    impactMercyThresholdBonus: number;
    /** Recorded pre-target-defense hit damage (H) for one Blast stack. */
    blastStackHitDamagePerProc: number;
    /** Blast's recorded H without the steady-state Condition Overload mean-field bonus. */
    blastStackHitDamagePerProcBeforeConditionOverload: number;
    /** Expected individual stack-expiry damage contributed by one attack. */
    blastExpectedExpiryDamagePerShot: number;
    /** Individual stack-expiry damage for one Blast proc. */
    blastExpiryDamagePerProc: number;
    gasCloudRadius: number;
    tauStatusVulnerability: number;
    /** AoE elemental status spread chance (0–1). Melee Influence-type arcane effect. */
    aoeElementalStatusSpreadChance: number;
    aoeElementalStatusSpreadRadius: number;
    directDamagePerStatusBonus: number;
    conditionOverloadDamagePerStatusBonus: number;
    conditionOverloadApplies: boolean;
    /** Fractional expected active weapon-generated status types for Condition Overload. */
    conditionOverloadStatusTypes: number;
    conditionOverloadDamageMultiplier: number;
    intrinsicDamagePerStatusBonus: number;
    intrinsicDamagePerStatusMode: IntrinsicDamagePerStatusMode;
    /** Fractional expected count of unique active status types in the steady-state mean-field model. */
    directDamageStatusTypes: number;
    /** Fractional expected count for intrinsic weapon passives using the full CO-style status list. */
    intrinsicDamageStatusTypes: number;
    directDamagePerStatusMultiplier: number;
    /** Quantized base damage before dynamic Condition Overload and direct-hit per-status bonuses. */
    damageBreakdownBeforePerStatus: Record<DamageKey, number>;
}

export interface TimedConditionalDamageStack {
    trigger: "onNonCriticalNoStatusHit";
    durationSeconds: number;
    maxStacks: number;
    damageBonusPerStack: number;
    qualifyingHitGroupProbability: number;
    initialStacks: number;
    steadyStateStacks: number;
}

const AIMING_UPTIME_ASSUMPTION = 0.75;
const ON_KILL_UPTIME_ASSUMPTION = 0.6;
const ON_HEADSHOT_KILL_UPTIME_ASSUMPTION = 0.35;
const ON_HIT_UPTIME_ASSUMPTION = 0.85;
const HIT_RATE_ASSUMPTION = 0.75;
function probabilityAtLeastOnePoissonArrival(expectedArrivals: number): number {
    const mean = Math.max(0, expectedArrivals);
    if (mean <= 0) return 0;
    if (mean >= 20) return 1;
    return -Math.expm1(-mean);
}
function normalizeHitShare(value: number | undefined): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value ?? 0)) : 0;
}

export interface DamageMetrics {
    modded: ModdedWeaponStats;
    burstDPS: number;
    sustainedDPS: number;
}

export interface MeleeAverageDpsParameters {
    /** Wiki stance-table direct damage multiplier for the selected combo. */
    totalDamageMultiplier: number;
    /** Wiki stance-table forced Slash proc multiplier for the selected combo. */
    totalSlashProcMultiplier: number;
    /** Wiki stance-table combo length in seconds, measured at 1.0 attack speed. */
    baseComboLengthSeconds: number;
}

export interface MeleeAverageDpsResult {
    directDamage: number;
    forcedSlashDamage: number;
    forcedSlashProcEquivalentHits: number;
    slashTickCount: number;
    averageHit: number;
    averageDps: number;
    expectedHitDamageMultiplier: number;
}

export interface DamageCalculationOptions {
    /** Status effects the selected enemy cannot receive. Immune proc weights are removed and the rest renormalized. */
    statusImmuneTypes?: Iterable<StatusDamageType>;
    /** Target-specific stack limits, such as four Cold stacks under Overguard or three Puncture stacks on an Overguarded VIP. */
    statusStackCaps?: Partial<Record<StatusDamageType, number>>;
    /** State used for conditional mod effects. Defaults to the documented realistic approximation. */
    conditionalState?: ConditionalState;
    /** Assumed statuses already active on the target. Default models a steady-state encounter. */
    targetStatusState?: "initial" | "steadyState";
    /** Skip per-attack DoT details in the optimizer hot path; steady-state DoT DPS is retained. */
    includeDoTTickDetails?: boolean;
    /** Include the qualifying-group metadata needed by finite-encounter timed stack progression. */
    includeTimedConditionalHitStackDetails?: boolean;
    /** Omit preview-only Burst and Sustained summaries when only modded encounter stats are needed. */
    includeDpsSummaries?: boolean;
    /** Target-specific identical-enemy kill rate for realistic Galvanized per-status stack estimates. */
    expectedKillRatePerSecond?: number;
    /** Wiki-backed target hit-location profile plus the player's assumed headshot share. */
    hitLocation?: HitLocationDamageProfile;
    /** Target class used by effects whose trigger explicitly requires an Eximus. */
    isEximusTarget?: boolean;
    /** Whether the initial scored attack begins against an active Overguard pool. */
    targetHasOverguard?: boolean;
}

/** Hit-location inputs supplied from Wiki-backed faction or named-enemy data. */
export interface HitLocationDamageProfile {
    /** Fraction of eligible direct attacks that hit a headshot location. */
    headshotRate?: number;
    /** Target body's headshot multiplier; usually 3×, but varies by target. */
    headshotMultiplier?: number;
    /** Critical-headshot multiplier applied to the weapon's Critical Damage inside the Wiki formula. 1 means no headcrit bonus. */
    criticalHeadshotMultiplier?: number;
    /** Sum of additive headshot-damage bonuses, applied multiplicatively to the headshot multiplier. */
    headshotMultiplierBonus?: number;
    /** Signed bodyshot damage bonus; e.g. Meticulous Aim's -45% is -0.45. */
    bodyshotDamageBonus?: number;
    /** Whether the modeled head hitbox is also a weak point. */
    headIsWeakPoint?: boolean;
    /** Weak-point damage bonus fraction applied under the Wiki head/body-part rule. */
    weakPointDamageBonus?: number;
    /** Critical Chance bonus fraction that applies only to weak-point hits. */
    weakPointCritChanceBonus?: number;
    /** Multiplicative Critical Chance factor for a buffed Deadly Maneuvers shot. */
    headshotCritChanceMultiplier?: number;
    /** Share of the next two shots that still have the Deadly Maneuvers buff. */
    headshotCritChanceMultiplierActiveShotShare?: number;
    /** False for area attacks, melee, and weapon classes outside this headshot model. */
    canHeadshot?: boolean;
}

export interface ConditionalState {
    mode: "initial" | "realistic" | "fullyStacked" | "custom";
    /** Externally maintained stacks to assume for every conditional effect in custom mode. */
    externalStacks?: number;
    /** Distinct additional status types already maintained on the target for Condition Overload (including Tau). */
    externalStatusTypeCount?: number;
    /** Named external statuses assumed active; these also feed direct per-status effects when eligible. */
    externalStatusTypes?: readonly ExternalStatusType[];
    /** Probability that the target starts with an externally applied Heat status. */
    externalHeatStatusPresenceProbability?: number;
    /** Additional distinct Vigilante set mods equipped outside this weapon. Exclude duplicate mod identities selected here. */
    externalVigilanteSetModCount?: number;
    /** Additional distinct Gladiator set mods equipped on the Warframe (0–3); exclude duplicate identities. */
    externalGladiatorSetModCount?: number;
    /** Additional distinct Nira set mods equipped on the Warframe (0–2); exclude duplicates of selected identities. */
    externalNiraSetModCount?: number;
    /** Assumed active Strain Infection cysts on this one impact (0–8); used for Burst scoring only. */
    strainInfectionCystsAtImpact?: number;
    /** Current Warframe Health for Basmu Dreadful Killshot; Burst snapshot only, ignored by finite/sustained objectives. */
    dreadfulKillshotCurrentHealth?: number;
    /** Health drained by the assumed most recent Hema reload (0–720); Burst snapshot only. */
    necrophagicVigorHealthDrained?: number;
    /** Remaining Deadly Maneuvers shots after a dodge (0–2); Burst snapshot only. */
    deadlyManeuversShotsRemaining?: number;
    /** Prior Critical Precision headshot projectiles (0–200); Tiberon Burst snapshot only. */
    criticalPrecisionHeadshotProjectiles?: number;
    /** Assume Dread is currently invisible; Unseen Dread Burst snapshot only. */
    unseenDreadInvisibilityActive?: boolean;
    /** Prior Catabolyst kills for Critical Mutation; direct Normal Attack Burst snapshot only. */
    criticalMutationPriorKills?: number;
    /** Flux Overdrive's current oscillating Status Chance bonus in percent; Burst snapshot only. */
    fluxOverdriveOscillatingStatusChancePercent?: number;
    /** Energy spent before Energy Channel's next melee strike (0–100); raw Burst estimate only. */
    energyChannelEnergySpent?: number;
    /** Incoming damage blocked before the next Silva & Aegis Heavy Attack; raw Burst estimate only. */
    avengingTruthIncomingDamageBlocked?: number;
    /** Stored Battacor Alt-Fire charges at impact (0–3); used for single-target Burst only. */
    battacorAltFireChargeCount?: number;
    /** Assume Sentient Barrage's full-charge bonus is ready for the next Alt-Fire discharge. */
    sentientBarrageNextDischargeReady?: boolean;
    /** Heat Damage bonus of the first external Heat source, as a multiplier bonus (0.9 = +90%). */
    externalHeatElementalDamageBonus?: number;
    /** Faction Damage bonus of the first external Heat source, as a multiplier bonus. */
    externalHeatFactionDamageBonus?: number;
    /** User-entered melee combo tier; selected heavy attacks use it, but post-attack combo consumption/rebuild is not simulated. */
    meleeComboMultiplier?: number;
    /** Internal event-profile flag: this selected Heavy Attack consumes an active Tennokai opportunity. */
    tennokaiAttackActive?: boolean;
    /** Internal expected-state probability that this selected Heavy Attack consumes an opportunity (0–1). */
    tennokaiAttackProbability?: number;
    /** Internal event-profile flag: a prior Tennokai kill has activated Truth's Flame's damage chain. */
    tennokaiKillChainActive?: boolean;
    /** Internal expected-state probability that Truth's Flame's damage chain is active (0–1). */
    tennokaiKillChainProbability?: number;
    /** Internal timeline override preserving Initial/Realistic conditional mode while changing combo between events. */
    meleeComboPointsAtImpact?: number;
    /** Editable normal-hit count between Heavy Attacks for the Tennokai cycle objective. */
    tennokaiRegularHitsBetweenHeavy?: number;
    /** Successful enemy attacks assumed blocked per Tennokai cycle (0–20). */
    tennokaiBlockedHitsBetweenHeavy?: number;
    /** User-selected ammo consumed by one Phantasma charged alternate-fire attack. */
    phantasmaChargeAmmo?: number;
    /** Assumed target distance for source effects with an explicit range condition. */
    targetDistanceMeters?: number;
    /** Explicit target distance used only by the selected attack's damage-falloff profile. */
    attackFalloffDistanceMeters?: number;
    /** Editable target radius for the experimental single-target pellet-cone estimate. */
    targetRadiusMeters?: number;
    /** User-entered post-Rifle-kill Buckshot spread minimum; manual Burst snapshot only. */
    overpressuredRoundsSpreadMinimumDegrees?: number;
    /** User-entered post-Rifle-kill Buckshot spread maximum; manual Burst snapshot only. */
    overpressuredRoundsSpreadMaximumDegrees?: number;
    /** Assume the player is sliding at impact; selected weapon perks may use this static contact-state condition. */
    playerSlidingAtImpact?: boolean;
}

export interface PelletHitEstimate {
    pelletsFired: number;
    /** Expected hits under the maximum listed spread angle (lower bound). */
    minimumExpectedHits: number;
    /** Expected hits using the midpoint of the listed spread angles. */
    nominalExpectedHits: number;
    /** Expected hits under the minimum listed spread angle (upper bound). */
    maximumExpectedHits: number;
    nominalSpreadDegrees: number;
    targetRadiusMeters: number;
    attackDistanceMeters: number;
}

/** Validate a user-entered effective spread range without inferring the augment's unknown numeric value. */
export function normalizeOverpressuredRoundsSpreadSnapshot(
    minimumSpreadDegrees: number | undefined,
    maximumSpreadDegrees: number | undefined,
): Pick<WeaponAttackPelletSpreadCone, "minimumSpreadDegrees" | "maximumSpreadDegrees"> | null {
    if (
        !Number.isFinite(minimumSpreadDegrees) ||
        !Number.isFinite(maximumSpreadDegrees) ||
        (minimumSpreadDegrees ?? 0) <= 0 ||
        (maximumSpreadDegrees ?? 0) < (minimumSpreadDegrees ?? 0) ||
        (maximumSpreadDegrees ?? 181) > 180
    ) return null;
    return {
        minimumSpreadDegrees: minimumSpreadDegrees ?? 0,
        maximumSpreadDegrees: maximumSpreadDegrees ?? 0,
    };
}

/**
 * Estimates centered-target pellet overlap using a deliberately idealized
 * center pellet plus uniform solid-angle sampling for the remaining pellets.
 * This is an experimental planning estimate, not the game's exact shotgun RNG.
 */
export function estimatePelletHits(
    spreadCone: WeaponAttackPelletSpreadCone | undefined,
    pelletCount: number,
    targetRadiusMeters: number | undefined,
    attackDistanceMeters: number | undefined,
): PelletHitEstimate | null {
    if (
        !spreadCone ||
        !Number.isFinite(pelletCount) || pelletCount <= 0 ||
        !Number.isFinite(targetRadiusMeters) || (targetRadiusMeters ?? 0) <= 0 ||
        !Number.isFinite(attackDistanceMeters) || (attackDistanceMeters ?? -1) < 0 ||
        !Number.isFinite(spreadCone.minimumSpreadDegrees) ||
        !Number.isFinite(spreadCone.maximumSpreadDegrees) ||
        spreadCone.minimumSpreadDegrees <= 0 ||
        spreadCone.maximumSpreadDegrees < spreadCone.minimumSpreadDegrees
    ) return null;

    const radius = targetRadiusMeters ?? 0;
    const distance = attackDistanceMeters ?? 0;
    const count = Math.max(0, pelletCount);
    const expectedAtSpread = (spreadDegrees: number) => {
        if (count <= 1 || distance === 0) return count;
        const spreadRadians = spreadDegrees * Math.PI / 180;
        const targetAngleRadians = Math.atan(radius / distance);
        const targetSolidAngle = 1 - Math.cos(Math.min(targetAngleRadians, spreadRadians));
        const coneSolidAngle = 1 - Math.cos(spreadRadians);
        const probability = coneSolidAngle > 0
            ? Math.max(0, Math.min(1, targetSolidAngle / coneSolidAngle))
            : 1;
        return Math.min(count, 1 + Math.max(0, count - 1) * probability);
    };
    const nominalSpreadDegrees = (spreadCone.minimumSpreadDegrees + spreadCone.maximumSpreadDegrees) / 2;
    return {
        pelletsFired: count,
        minimumExpectedHits: expectedAtSpread(spreadCone.maximumSpreadDegrees),
        nominalExpectedHits: expectedAtSpread(nominalSpreadDegrees),
        maximumExpectedHits: expectedAtSpread(spreadCone.minimumSpreadDegrees),
        nominalSpreadDegrees,
        targetRadiusMeters: radius,
        attackDistanceMeters: distance,
    };
}

/** Accuracy changes alter pellet spread, which this experimental estimator does not model. */
export function hasAccuracyAffectingPelletEffect(effects: readonly (ModEffect | null | undefined)[]): boolean {
    return effects.some((effect) =>
        Math.abs(effect?.accuracyBonus ?? 0) > 1e-9 ||
        effect?.conditionalEffects?.some((conditional) => Math.abs(conditional.stats.accuracyBonus ?? 0) > 1e-9),
    );
}

export const MAX_STRAIN_INFECTION_CYSTS = 8;

export function normalizeStrainInfectionCystCount(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_STRAIN_INFECTION_CYSTS, Math.floor(value ?? 0)))
        : 0;
}

export function normalizeDreadfulKillshotCurrentHealth(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.floor(value ?? 0))
        : 0;
}

export const MAX_NECROPHAGIC_VIGOR_HEALTH_DRAIN = 720;

export function normalizeNecrophagicVigorHealthDrained(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_NECROPHAGIC_VIGOR_HEALTH_DRAIN, Math.floor(value ?? 0)))
        : 0;
}

/** Converts the selected rank and prior-reload health drain into the shared CC/CD snapshot, capped at +360%. */
export function necrophagicVigorBonusFromHealthDrained(
    per20HealthBonus: number,
    healthDrained: number | undefined,
): number {
    if (!Number.isFinite(per20HealthBonus) || per20HealthBonus <= 0) return 0;
    const healthSteps = Math.floor(normalizeNecrophagicVigorHealthDrained(healthDrained) / 20);
    return Math.min(3.6, healthSteps * per20HealthBonus);
}

export function normalizeDeadlyManeuversShotsRemaining(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(2, Math.floor(value ?? 0)))
        : 0;
}

export const MAX_CRITICAL_PRECISION_HEADSHOT_PROJECTILES = 200;

export function normalizeCriticalPrecisionHeadshotProjectiles(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_CRITICAL_PRECISION_HEADSHOT_PROJECTILES, Math.floor(value ?? 0)))
        : 0;
}

export const MAX_CRITICAL_MUTATION_PRIOR_KILLS = 60;

export function normalizeCriticalMutationPriorKills(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_CRITICAL_MUTATION_PRIOR_KILLS, Math.floor(value ?? 0)))
        : 0;
}

export const MAX_FLUX_OVERDRIVE_OSCILLATING_STATUS_CHANCE_PERCENT = 100.8;

export function normalizeFluxOverdriveOscillatingStatusChancePercent(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_FLUX_OVERDRIVE_OSCILLATING_STATUS_CHANCE_PERCENT, value ?? 0))
        : 0;
}

export const MAX_ENERGY_CHANNEL_ENERGY_SPENT = 100;

export function normalizeEnergyChannelEnergySpent(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_ENERGY_CHANNEL_ENERGY_SPENT, value ?? 0))
        : 0;
}

/** Raw rank-scaled bonus for one assumed next melee hit, before target mitigation. */
export function calculateEnergyChannelNextHitBonusDamage(
    bonusDamagePerEnergy: number,
    maximumBonusDamage: number,
    energySpent: number | undefined,
): number {
    if (!Number.isFinite(bonusDamagePerEnergy) || bonusDamagePerEnergy <= 0 ||
        !Number.isFinite(maximumBonusDamage) || maximumBonusDamage <= 0) return 0;
    return Math.min(
        normalizeEnergyChannelEnergySpent(energySpent) * bonusDamagePerEnergy,
        maximumBonusDamage,
    );
}

/** Keep the user-supplied blocked hit finite and nonnegative without inventing a gameplay cap. */
export function normalizeAvengingTruthIncomingDamageBlocked(value: number | undefined): number {
    return Number.isFinite(value) ? Math.max(0, value ?? 0) : 0;
}

/** Separate raw stored damage; damage-type, elemental, combo, and target mitigation steps are intentionally omitted. */
export function calculateAvengingTruthStoredDamage(
    damageAbsorptionFraction: number,
    incomingDamageBlocked: number | undefined,
): number {
    if (!Number.isFinite(damageAbsorptionFraction) || damageAbsorptionFraction <= 0) return 0;
    return normalizeAvengingTruthIncomingDamageBlocked(incomingDamageBlocked) * damageAbsorptionFraction;
}

export const MAX_BATTACOR_ALT_FIRE_CHARGES = 3;

export function normalizeBattacorAltFireChargeCount(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_BATTACOR_ALT_FIRE_CHARGES, Math.floor(value ?? 0)))
        : 0;
}

/** Converts Dreadful Killshot's rank value and current-health snapshot to its capped, 20%-quantized bonus. */
export function dreadfulKillshotBonusFromCurrentHealth(
    per75HealthBonus: number,
    currentHealth: number | undefined,
): number {
    if (!Number.isFinite(per75HealthBonus) || per75HealthBonus <= 0) return 0;
    const healthSteps = Math.floor(normalizeDreadfulKillshotCurrentHealth(currentHealth) / 75);
    const perStepPercent = Math.round(per75HealthBonus * 100);
    const unroundedPercent = healthSteps * perStepPercent;
    const roundedPercent = Math.floor((unroundedPercent + Number.EPSILON) / 20) * 20;
    return Math.min(360, roundedPercent) / 100;
}

/** Remove assumptions reserved for Burst scoring when evaluating other objectives. */
export function withoutBurstOnlyConditionalAssumptions(
    state: ConditionalState | undefined,
): ConditionalState | undefined {
    if (!state || (
        normalizeStrainInfectionCystCount(state.strainInfectionCystsAtImpact) === 0 &&
        normalizeDreadfulKillshotCurrentHealth(state.dreadfulKillshotCurrentHealth) === 0 &&
        normalizeNecrophagicVigorHealthDrained(state.necrophagicVigorHealthDrained) === 0 &&
        normalizeDeadlyManeuversShotsRemaining(state.deadlyManeuversShotsRemaining) === 0 &&
        normalizeCriticalPrecisionHeadshotProjectiles(state.criticalPrecisionHeadshotProjectiles) === 0 &&
        state.unseenDreadInvisibilityActive !== true &&
        normalizeCriticalMutationPriorKills(state.criticalMutationPriorKills) === 0 &&
        normalizeFluxOverdriveOscillatingStatusChancePercent(state.fluxOverdriveOscillatingStatusChancePercent) === 0 &&
        normalizeEnergyChannelEnergySpent(state.energyChannelEnergySpent) === 0 &&
        normalizeAvengingTruthIncomingDamageBlocked(state.avengingTruthIncomingDamageBlocked) === 0 &&
        normalizeBattacorAltFireChargeCount(state.battacorAltFireChargeCount) === 0 &&
        state.sentientBarrageNextDischargeReady !== true &&
        normalizeOverpressuredRoundsSpreadSnapshot(
            state.overpressuredRoundsSpreadMinimumDegrees,
            state.overpressuredRoundsSpreadMaximumDegrees,
        ) === null
    )) return state;
    return {
        ...state,
        strainInfectionCystsAtImpact: 0,
        dreadfulKillshotCurrentHealth: 0,
        necrophagicVigorHealthDrained: 0,
        deadlyManeuversShotsRemaining: 0,
        criticalPrecisionHeadshotProjectiles: 0,
        unseenDreadInvisibilityActive: false,
        criticalMutationPriorKills: 0,
        fluxOverdriveOscillatingStatusChancePercent: 0,
        energyChannelEnergySpent: 0,
        avengingTruthIncomingDamageBlocked: 0,
        battacorAltFireChargeCount: 0,
        sentientBarrageNextDischargeReady: false,
        overpressuredRoundsSpreadMinimumDegrees: undefined,
        overpressuredRoundsSpreadMaximumDegrees: undefined,
    };
}

export const DEFAULT_CONDITIONAL_STATE: Readonly<ConditionalState> = Object.freeze({ mode: "realistic" });

export interface AttackDamageFalloffResult {
    /** Null means no attack-falloff distance was entered; the preview assumes full damage. */
    distanceMeters: number | null;
    /** Fraction of pre-falloff damage retained at this target distance. */
    damageMultiplier: number;
    startDistanceMeters: number | null;
    endDistanceMeters: number | null;
    minimumDamageMultiplier: number | null;
    /** Multiplier applied to both falloff endpoints from compatible range/speed/radius effects. */
    falloffDistanceMultiplier: number;
    /** Wiki-listed maximum range and whether its hit cap is enforced for this profile. */
    maximumRangeMeters: number | null;
    maximumRangeBehavior: WeaponAttackMaximumRangeBehavior | null;
    exceedsListedMaximumRange: boolean;
    isOutOfRangeMiss: boolean;
    sourceUrl: string | null;
    maximumRangeSourceUrl: string | null;
}

function calculateAttackDamageFalloff(
    weapon: WeaponEntry,
    mods: readonly (ModEffect | null)[],
    distanceInput: number | undefined,
    useOverpressuredRoundsBurstSnapshot = false,
): AttackDamageFalloffResult | null {
    const profile = weapon.selectedAttackDamageFalloff;
    const maximumRangeMeters = Number.isFinite(weapon.selectedAttackMaximumRangeMeters)
        ? Math.max(0, weapon.selectedAttackMaximumRangeMeters ?? 0)
        : null;
    const maximumRangeBehavior = weapon.selectedAttackMaximumRangeBehavior ?? null;
    if (!profile && maximumRangeMeters === null) return null;

    const distanceMeters = Number.isFinite(distanceInput)
        ? Math.max(0, distanceInput ?? 0)
        : null;
    const rangeBonus = mods.reduce((sum, effect) => sum + (effect?.rangeBonus ?? 0), 0);
    const projectileSpeedBonus = mods.reduce((sum, effect) => sum + (effect?.projectileSpeedBonus ?? 0), 0);
    const blastRadiusBonus = mods.reduce((sum, effect) => sum + (effect?.blastRadiusBonus ?? 0), 0);
    const overpressuredRoundsFalloffDistanceBonus = useOverpressuredRoundsBurstSnapshot
        ? mods.reduce((sum, effect) => sum + (effect?.overpressuredRoundsFalloffDistanceBonus ?? 0), 0)
        : 0;
    const hasScale = (scale: WeaponAttackDamageFalloff["scaleBy"][number]) =>
        profile?.scaleBy.includes(scale) === true;
    // Range, Projectile Speed, and Blast Radius are independent game stats.
    // Their falloff extensions are multiplied when a profile responds to more
    // than one of them; the Wiki does not document a combined-stat formula.
    const falloffDistanceMultiplier = profile
        ? Math.max(0, 1 + overpressuredRoundsFalloffDistanceBonus) *
            Math.max(0, 1 + (hasScale("weaponRange") ? rangeBonus : 0)) *
            Math.max(0, 1 + (hasScale("projectileSpeed") ? projectileSpeedBonus : 0)) *
            Math.max(0, 1 + (hasScale("blastRadius") ? blastRadiusBonus : 0))
        : 1;
    const startDistanceMeters = profile ? profile.startDistanceMeters * falloffDistanceMultiplier : null;
    const endDistanceMeters = profile ? profile.endDistanceMeters * falloffDistanceMultiplier : null;
    let damageMultiplier = 1;
    if (profile && distanceMeters !== null) {
        if (distanceMeters <= (startDistanceMeters ?? 0)) {
            damageMultiplier = 1;
        } else if ((endDistanceMeters ?? 0) <= (startDistanceMeters ?? 0) || distanceMeters >= (endDistanceMeters ?? 0)) {
            damageMultiplier = profile.minimumDamageMultiplier;
        } else {
            const progress = (distanceMeters - (startDistanceMeters ?? 0)) /
                ((endDistanceMeters ?? 0) - (startDistanceMeters ?? 0));
            damageMultiplier = 1 - progress * (1 - profile.minimumDamageMultiplier);
        }
    }

    const exceedsListedMaximumRange = maximumRangeMeters !== null && distanceMeters !== null &&
        distanceMeters > maximumRangeMeters;
    const isOutOfRangeMiss = maximumRangeBehavior === "hardHitCap" && exceedsListedMaximumRange;
    if (isOutOfRangeMiss) damageMultiplier = 0;

    return {
        distanceMeters,
        damageMultiplier,
        startDistanceMeters,
        endDistanceMeters,
        minimumDamageMultiplier: profile?.minimumDamageMultiplier ?? null,
        falloffDistanceMultiplier,
        maximumRangeMeters,
        maximumRangeBehavior,
        exceedsListedMaximumRange,
        isOutOfRangeMiss,
        sourceUrl: profile?.sourceUrl ?? null,
        maximumRangeSourceUrl: weapon.selectedAttackMaximumRangeSourceUrl ?? null,
    };
}

function emptyBreakdown(): Record<DamageKey, number> {
    return {
        impact: 0, puncture: 0, slash: 0,
        heat: 0, cold: 0, electricity: 0, toxin: 0,
        blast: 0, radiation: 0, gas: 0, magnetic: 0, viral: 0, corrosive: 0,
        void: 0, tau: 0, true: 0,
    };
}

export interface HitDamageMultiplierOutcome {
    multiplier: number;
    probability: number;
    /** Conditional DoT seed multipliers for this hit, before weapon/target seed terms. */
    dotDamageMultiplierByType?: Partial<Record<StatusDamageType, number>>;
}

type HitDamageMultiplierOutcomeWithDotCrit = HitDamageMultiplierOutcome & {
    dotCriticalDamageMultiplier: number;
};

const DOT_STATUS_DAMAGE_KEY_ORDER: readonly StatusDamageType[] = [
    "blast", "electricity", "gas", "heat", "slash", "toxin",
];

function normalizeHitDamageMultiplierOutcomes(
    outcomes: readonly HitDamageMultiplierOutcome[],
): HitDamageMultiplierOutcome[] {
    const merged = new Map<string, HitDamageMultiplierOutcome>();
    for (const outcome of outcomes) {
        const multiplier = Math.max(0, Number.isFinite(outcome.multiplier) ? outcome.multiplier : 0);
        const probability = Math.max(0, Number.isFinite(outcome.probability) ? outcome.probability : 0);
        if (probability <= 0) continue;
        const dotDamageMultipliers = outcome.dotDamageMultiplierByType;
        let dotDamageKey = "";
        if (dotDamageMultipliers) {
            for (const type of DOT_STATUS_DAMAGE_KEY_ORDER) {
                if (!Object.prototype.propertyIsEnumerable.call(dotDamageMultipliers, type)) continue;
                if (dotDamageKey) dotDamageKey += ",";
                const value = dotDamageMultipliers[type];
                dotDamageKey += `${type}:${Number.isFinite(value) ? value!.toPrecision(12) : "0"}`;
            }
        }
        const key = `${multiplier.toPrecision(12)}|${dotDamageKey}`;
        const existing = merged.get(key);
        if (existing) existing.probability += probability;
        else merged.set(key, {
            multiplier,
            probability,
            // The normalizer's callers build fresh DoT maps for these rows;
            // retain the owned map instead of cloning it a second time.
            ...(dotDamageMultipliers
                ? { dotDamageMultiplierByType: dotDamageMultipliers }
                : {}),
        });
    }
    const normalized = [...merged.values()];
    let totalProbability = 0;
    for (const outcome of normalized) totalProbability += outcome.probability;
    if (totalProbability <= 0) return [{ multiplier: 1, probability: 1 }];
    for (const outcome of normalized) outcome.probability /= totalProbability;
    return normalized;
}

function getCriticalTierOutcomes(critChance: number, enhancementChance: number): Array<{ tier: number; probability: number }> {
    const chance = Math.max(0, Number.isFinite(critChance) ? critChance : 0);
    const enhancement = Math.max(0, Math.min(1, Number.isFinite(enhancementChance) ? enhancementChance : 0));
    const guaranteedTier = Math.floor(chance);
    const fractionalTierChance = chance - guaranteedTier;
    const baseTiers = fractionalTierChance > 0
        ? [
            { tier: guaranteedTier, probability: 1 - fractionalTierChance },
            { tier: guaranteedTier + 1, probability: fractionalTierChance },
        ]
        : [{ tier: guaranteedTier, probability: 1 }];
    const outcomes: Array<{ tier: number; probability: number }> = [];
    for (const outcome of baseTiers) {
        if (outcome.tier <= 0 || enhancement <= 0) {
            outcomes.push(outcome);
        } else {
            outcomes.push(
                { tier: outcome.tier, probability: outcome.probability * (1 - enhancement) },
                { tier: outcome.tier + 1, probability: outcome.probability * enhancement },
            );
        }
    }
    return outcomes;
}

function getNonCriticalProcOutcomes(
    procs: readonly NonCriticalHitDamageProc[],
): HitDamageMultiplierOutcome[] {
    const meanMultiplier = procs.reduce((multiplier, proc) => {
        const chance = Math.max(0, Math.min(1, Number.isFinite(proc.chance) ? proc.chance : 0));
        const bonus = Math.max(0, Number.isFinite(proc.damageBonus) ? proc.damageBonus : 0);
        return multiplier * (1 + chance * bonus);
    }, 1);
    let outcomes: HitDamageMultiplierOutcome[] = [{ multiplier: 1, probability: 1 }];
    for (const proc of procs) {
        const chance = Math.max(0, Math.min(1, Number.isFinite(proc.chance) ? proc.chance : 0));
        const bonus = Math.max(0, Number.isFinite(proc.damageBonus) ? proc.damageBonus : 0);
        if (chance <= 0 || bonus <= 0) continue;
        const nextOutcomes = normalizeHitDamageMultiplierOutcomes(outcomes.flatMap((outcome) => [
            { multiplier: outcome.multiplier, probability: outcome.probability * (1 - chance) },
            { multiplier: outcome.multiplier * (1 + bonus), probability: outcome.probability * chance },
        ]));
        if (nextOutcomes.length > MAX_EXACT_NONCRITICAL_PROC_OUTCOMES) {
            return [{ multiplier: meanMultiplier, probability: 1 }];
        }
        outcomes = nextOutcomes;
    }
    return outcomes;
}

function getHitDamageOutcomesForCritChance(
    critChance: number,
    critMultiplier: number,
    baseDamageMultiplier: number,
    criticalDamageMultiplier: number,
    nonCriticalProcOutcomes: readonly HitDamageMultiplierOutcome[],
    critTierEnhancementChance: number,
): HitDamageMultiplierOutcomeWithDotCrit[] {
    const critOutcomes = getCriticalTierOutcomes(critChance, critTierEnhancementChance);
    const outcomes: HitDamageMultiplierOutcomeWithDotCrit[] = [];
    for (const crit of critOutcomes) {
        if (crit.tier <= 0) {
            for (const proc of nonCriticalProcOutcomes) {
                outcomes.push({
                    multiplier: baseDamageMultiplier * proc.multiplier,
                    probability: crit.probability * proc.probability,
                    dotCriticalDamageMultiplier: 1,
                });
            }
        } else {
            const critDamage = 1 + crit.tier * (criticalDamageMultiplier * Math.max(0, critMultiplier) - 1);
            outcomes.push({
                multiplier: baseDamageMultiplier * critDamage,
                probability: crit.probability,
                dotCriticalDamageMultiplier: critDamage,
            });
        }
    }
    return outcomes;
}

/**
 * Returns the discrete per-projectile hit multipliers whose weighted mean is
 * `avgHitDamageMultiplier`. Keeping the outcomes lets target-pool threshold
 * calculations average capped damage and break probability instead of
 * comparing one expected hit with a pool boundary.
 */
export function getHitDamageMultiplierOutcomes(
    critChance: number,
    critMult: number,
    nonCriticalHitDamageProcs: readonly NonCriticalHitDamageProc[] = [],
    hitLocation?: HitLocationDamageProfile,
    critTierEnhancementChance = 0,
): HitDamageMultiplierOutcome[] {
    const normalizedCritChance = Math.max(0, Number.isFinite(critChance) ? critChance : 0);
    const normalizedEnhancementChance = Math.max(0, Math.min(1,
        Number.isFinite(critTierEnhancementChance) ? critTierEnhancementChance : 0,
    ));
    const procOutcomes = getNonCriticalProcOutcomes(nonCriticalHitDamageProcs);
    const attachDotDamageMultipliers = (
        outcome: HitDamageMultiplierOutcomeWithDotCrit,
        hitLocationMultiplierForType: (type: StatusDamageType) => number = () => 1,
    ): HitDamageMultiplierOutcome => {
        const { dotCriticalDamageMultiplier, ...hitOutcome } = outcome;
        return {
            ...hitOutcome,
            dotDamageMultiplierByType: {
                slash: dotCriticalDamageMultiplier * hitLocationMultiplierForType("slash"),
                heat: dotCriticalDamageMultiplier * hitLocationMultiplierForType("heat"),
                electricity: dotCriticalDamageMultiplier * hitLocationMultiplierForType("electricity"),
                toxin: dotCriticalDamageMultiplier * hitLocationMultiplierForType("toxin"),
                gas: dotCriticalDamageMultiplier * hitLocationMultiplierForType("gas"),
                blast: dotCriticalDamageMultiplier * hitLocationMultiplierForType("blast"),
            },
        };
    };
    if (!hitLocation) {
        return normalizeHitDamageMultiplierOutcomes(getHitDamageOutcomesForCritChance(
            normalizedCritChance,
            critMult,
            1,
            1,
            procOutcomes,
            normalizedEnhancementChance,
        ).map((outcome) => attachDotDamageMultipliers(outcome)));
    }

    const headshotRate = hitLocation.canHeadshot === false
        ? 0
        : Math.max(0, Math.min(1, Number.isFinite(hitLocation.headshotRate) ? hitLocation.headshotRate ?? 0 : 0));
    const bodyshotDamageBonus = Number.isFinite(hitLocation.bodyshotDamageBonus)
        ? hitLocation.bodyshotDamageBonus ?? 0
        : 0;
    const bodyshotMultiplier = Math.max(0, 1 + bodyshotDamageBonus);
    const headshotMultiplierBonus = Number.isFinite(hitLocation.headshotMultiplierBonus)
        ? hitLocation.headshotMultiplierBonus ?? 0
        : 0;
    const baseHeadshotMultiplier = Math.max(0,
        Number.isFinite(hitLocation.headshotMultiplier) ? hitLocation.headshotMultiplier ?? 1 : 1,
    );
    const weakPointDamageBonus = hitLocation.headIsWeakPoint && Number.isFinite(hitLocation.weakPointDamageBonus)
        ? hitLocation.weakPointDamageBonus ?? 0
        : 0;
    const weakPointCritChanceBonus = hitLocation.headIsWeakPoint && Number.isFinite(hitLocation.weakPointCritChanceBonus)
        ? hitLocation.weakPointCritChanceBonus ?? 0
        : 0;
    const headshotMultiplier = Math.max(0, baseHeadshotMultiplier + 1.5 * weakPointDamageBonus) *
        Math.max(0, 1 + headshotMultiplierBonus);
    const criticalHeadshotMultiplier = Math.max(0,
        Number.isFinite(hitLocation.criticalHeadshotMultiplier) ? hitLocation.criticalHeadshotMultiplier ?? 2 : 2,
    );
    const baseHeadshotCritChance = Math.max(0, normalizedCritChance + weakPointCritChanceBonus);
    const activeCritChanceMultiplier = Math.max(0,
        Number.isFinite(hitLocation.headshotCritChanceMultiplier) ? hitLocation.headshotCritChanceMultiplier ?? 1 : 1,
    );
    const activeShotShare = Math.max(0, Math.min(1,
        Number.isFinite(hitLocation.headshotCritChanceMultiplierActiveShotShare)
            ? hitLocation.headshotCritChanceMultiplierActiveShotShare ?? 1
            : 1,
    ));

    const outcomes: HitDamageMultiplierOutcome[] = [];
    const bodyshotDotMultiplierForType = (type: StatusDamageType) => {
        const bodyshotFactor = Math.max(0, 1 + bodyshotDamageBonus);
        const doubledBodyshotPenalty = type === "slash" || type === "heat" ||
            type === "toxin" || type === "blast";
        return doubledBodyshotPenalty ? bodyshotFactor * bodyshotFactor : bodyshotFactor;
    };
    const headshotDotMultiplier = Math.max(0, baseHeadshotMultiplier) *
        Math.max(0, 1 + headshotMultiplierBonus) *
        (hitLocation.headIsWeakPoint ? Math.max(0, 1 + weakPointDamageBonus) : 1);
    for (const outcome of getHitDamageOutcomesForCritChance(
        normalizedCritChance,
        critMult,
        bodyshotMultiplier,
        1,
        procOutcomes,
        normalizedEnhancementChance,
    )) {
        outcomes.push({
            ...attachDotDamageMultipliers(outcome, bodyshotDotMultiplierForType),
            probability: outcome.probability * (1 - headshotRate),
        });
    }
    const headshotVariants = [
        { critChance: baseHeadshotCritChance, probability: 1 - activeShotShare },
        { critChance: baseHeadshotCritChance * activeCritChanceMultiplier, probability: activeShotShare },
    ];
    for (const variant of headshotVariants) {
        if (variant.probability <= 0 || headshotRate <= 0) continue;
        for (const outcome of getHitDamageOutcomesForCritChance(
            variant.critChance,
            critMult,
            headshotMultiplier,
            criticalHeadshotMultiplier,
            procOutcomes,
            normalizedEnhancementChance,
        )) {
            outcomes.push({
                ...attachDotDamageMultipliers(outcome, () => headshotDotMultiplier),
                probability: outcome.probability * variant.probability * headshotRate,
            });
        }
    }
    return normalizeHitDamageMultiplierOutcomes(outcomes);
}

export function avgCritMultiplier(critChance: number, critMult: number): number {
    if (critChance <= 0) return 1;
    return 1 + critChance * (critMult - 1);
}

/** Expected per-hit multiplier across critical tiers and independent noncritical-hit proc events. */
export function avgHitDamageMultiplier(
    critChance: number,
    critMult: number,
    nonCriticalHitDamageProcs: readonly NonCriticalHitDamageProc[] = [],
    hitLocation?: HitLocationDamageProfile,
    critTierEnhancementChance = 0,
): number {
    const normalizedCritChance = Math.max(0, Number.isFinite(critChance) ? critChance : 0);
    const normalizedEnhancementChance = Math.max(0, Math.min(1,
        Number.isFinite(critTierEnhancementChance) ? critTierEnhancementChance : 0,
    ));
    // Vigilante upgrades a landed Primary crit by one tier. The expected tier
    // increment is weighted by both the set chance and the chance to crit.
    // https://wiki.warframe.com/w/Set_Mod
    // https://wiki.warframe.com/w/Enemy_Body_Parts
    const expectedCritTierForChance = (chance: number) =>
        chance + Math.min(1, chance) * normalizedEnhancementChance;
    const expectedCritTier = expectedCritTierForChance(normalizedCritChance);
    const critDamage = avgCritMultiplier(expectedCritTier, critMult);
    const nonCriticalChance = Math.max(0, 1 - Math.min(1, normalizedCritChance));
    const expectedProcMultiplier = nonCriticalHitDamageProcs.reduce((multiplier, proc) => {
        const chance = Math.max(0, Math.min(1, Number.isFinite(proc.chance) ? proc.chance : 0));
        const bonus = Math.max(0, Number.isFinite(proc.damageBonus) ? proc.damageBonus : 0);
        return multiplier * (1 + chance * bonus);
    }, 1);
    const ordinaryHitMultiplier = critDamage + nonCriticalChance * (expectedProcMultiplier - 1);
    if (!hitLocation) return ordinaryHitMultiplier;

    const headshotRate = hitLocation.canHeadshot === false
        ? 0
        : Math.max(0, Math.min(1, Number.isFinite(hitLocation.headshotRate) ? hitLocation.headshotRate ?? 0 : 0));
    const bodyshotDamageBonus = Number.isFinite(hitLocation.bodyshotDamageBonus)
        ? hitLocation.bodyshotDamageBonus ?? 0
        : 0;
    const headshotMultiplierBonus = Number.isFinite(hitLocation.headshotMultiplierBonus)
        ? hitLocation.headshotMultiplierBonus ?? 0
        : 0;
    const bodyshotMultiplier = Math.max(0, 1 + bodyshotDamageBonus);
    const baseHeadshotMultiplier = Math.max(0, Number.isFinite(hitLocation.headshotMultiplier) ? hitLocation.headshotMultiplier ?? 1 : 1);
    const weakPointDamageBonus = hitLocation.headIsWeakPoint && Number.isFinite(hitLocation.weakPointDamageBonus)
        ? hitLocation.weakPointDamageBonus ?? 0
        : 0;
    const weakPointCritChanceBonus = hitLocation.headIsWeakPoint && Number.isFinite(hitLocation.weakPointCritChanceBonus)
        ? hitLocation.weakPointCritChanceBonus ?? 0
        : 0;
    const headshotMultiplier = Math.max(0, baseHeadshotMultiplier + 1.5 * weakPointDamageBonus) *
        Math.max(0, 1 + headshotMultiplierBonus);
    const criticalHeadshotMultiplier = Math.max(0, Number.isFinite(hitLocation.criticalHeadshotMultiplier)
        ? hitLocation.criticalHeadshotMultiplier ?? 2
        : 2);
    const ordinaryNonCritProcBonus = nonCriticalChance * (expectedProcMultiplier - 1);
    const bodyshotDamage = bodyshotMultiplier * (critDamage + ordinaryNonCritProcBonus);
    const baseHeadshotCritChance = Math.max(0, normalizedCritChance + weakPointCritChanceBonus);
    const activeCritChanceMultiplier = Math.max(0, Number.isFinite(hitLocation.headshotCritChanceMultiplier)
        ? hitLocation.headshotCritChanceMultiplier ?? 1
        : 1);
    const activeShotShare = Math.max(0, Math.min(1, Number.isFinite(hitLocation.headshotCritChanceMultiplierActiveShotShare)
        ? hitLocation.headshotCritChanceMultiplierActiveShotShare ?? 1
        : 1));
    const headshotDamageForCritChance = (chance: number) => {
        const tier = expectedCritTierForChance(chance);
        const headshotCritDamage = 1 + tier * (criticalHeadshotMultiplier * Math.max(0, critMult) - 1);
        const headshotNonCriticalChance = Math.max(0, 1 - Math.min(1, chance));
        const headshotNonCritProcBonus = headshotNonCriticalChance * (expectedProcMultiplier - 1);
        return headshotMultiplier * (headshotCritDamage + headshotNonCritProcBonus);
    };
    const baselineHeadshotDamage = headshotDamageForCritChance(baseHeadshotCritChance);
    const activeHeadshotDamage = headshotDamageForCritChance(baseHeadshotCritChance * activeCritChanceMultiplier);
    const headshotDamage = baselineHeadshotDamage * (1 - activeShotShare) + activeHeadshotDamage * activeShotShare;
    return bodyshotDamage * (1 - headshotRate) + headshotDamage * headshotRate;
}

/**
 * Relative DoT seed multiplier inherited from the hit location that applied
 * each proc. Meticulous Aim's current Wiki notes specify a doubled bodyshot
 * penalty for Slash, Heat, Toxin, and Blast; Electricity and Gas inherit one
 * bodyshot penalty, and headshots do not receive the bodyshot penalty.
 */
export function getHitLocationDotDamageMultiplier(
    critChance: number,
    critMultiplier: number,
    hitLocation?: HitLocationDamageProfile,
    damageType?: DamageType,
    critTierEnhancementChance = 0,
): number {
    if (!hitLocation) return 1;
    // The calculator's DoT seed uses the inducing hit's critical tier, but
    // noncritical direct-hit bonuses are not inherited by status damage.
    const baseline = avgHitDamageMultiplier(critChance, critMultiplier, [], undefined, critTierEnhancementChance);
    if (baseline <= 0) return 0;
    const bodyshotDamageBonus = Number.isFinite(hitLocation.bodyshotDamageBonus)
        ? hitLocation.bodyshotDamageBonus ?? 0
        : 0;
    const bodyshotDamageFactor = Math.max(0, 1 + bodyshotDamageBonus);
    const doubledBodyshotPenalty = damageType === "slash" || damageType === "heat" ||
        damageType === "toxin" || damageType === "blast";
    const dotHitLocation = {
        ...hitLocation,
        bodyshotDamageBonus: doubledBodyshotPenalty
            ? bodyshotDamageFactor * bodyshotDamageFactor - 1
            : bodyshotDamageBonus,
    };
    const headshotRate = hitLocation.canHeadshot === false
        ? 0
        : Math.max(0, Math.min(1, Number.isFinite(hitLocation.headshotRate) ? hitLocation.headshotRate ?? 0 : 0));
    const bodyshotMultiplier = avgHitDamageMultiplier(
        critChance,
        critMultiplier,
        [],
        { ...dotHitLocation, headshotRate: 0, headIsWeakPoint: false, weakPointDamageBonus: 0, weakPointCritChanceBonus: 0 },
        critTierEnhancementChance,
    ) / baseline;
    const headshotMultiplier = avgHitDamageMultiplier(
        critChance,
        critMultiplier,
        [],
        { ...dotHitLocation, headshotRate: 1, weakPointDamageBonus: 0 },
        critTierEnhancementChance,
    ) / baseline;
    // The Wiki DoT rule uses Weak Point Multiplier × (1 + Weak Point Damage Bonus).
    // The direct-hit rule instead adds 1.5× the bonus to a head weakpoint multiplier.
    // https://wiki.warframe.com/w/Damage/Calculation
    const weakPointDotMultiplier = hitLocation.headIsWeakPoint
        ? Math.max(0, 1 + (Number.isFinite(hitLocation.weakPointDamageBonus) ? hitLocation.weakPointDamageBonus ?? 0 : 0))
        : 1;
    return bodyshotMultiplier * (1 - headshotRate) +
        headshotMultiplier * weakPointDotMultiplier * headshotRate;
}

/**
 * Wiki stance-comparison DPS formula using the build's quantized, pre-target hit
 * damage, the stance's direct and forced-Slash combo multipliers, and expected
 * per-hit damage multiplier. Source data is supplied by the stance catalog.
 */
export function calculateMeleeAverageDps(
    stats: Pick<ModdedWeaponStats, "totalDamage" | "critChance" | "critMultiplier" | "fireRate" | "nonCriticalHitDamageProcs" | "slashDotTickDamagePerProc" | "statusDurationMultiplier">,
    parameters: MeleeAverageDpsParameters,
): MeleeAverageDpsResult | null {
    const values = [
        stats.totalDamage,
        stats.critChance,
        stats.critMultiplier,
        stats.fireRate,
        parameters.totalDamageMultiplier,
        parameters.totalSlashProcMultiplier,
        parameters.baseComboLengthSeconds,
        stats.slashDotTickDamagePerProc,
        stats.statusDurationMultiplier,
    ];
    if (
        !values.every(Number.isFinite) ||
        stats.totalDamage < 0 || stats.critChance < 0 || stats.critMultiplier < 0 || stats.fireRate < 0 ||
        stats.slashDotTickDamagePerProc < 0 || stats.statusDurationMultiplier < 0 ||
        parameters.totalDamageMultiplier < 0 || parameters.totalSlashProcMultiplier < 0 ||
        parameters.totalDamageMultiplier + parameters.totalSlashProcMultiplier <= 0 ||
        parameters.baseComboLengthSeconds <= 0
    ) return null;

    const expectedHitDamageMultiplier = avgHitDamageMultiplier(
        stats.critChance,
        stats.critMultiplier,
        stats.nonCriticalHitDamageProcs,
    );
    const directDamage =
        parameters.totalDamageMultiplier * stats.totalDamage * expectedHitDamageMultiplier;
    const slashCoefficient = STATUS_EFFECT_RULES.slash.dotCoefficient ?? 0;
    const baseSlashTickCount = countStatusDamageTicks(
        "slash",
        STATUS_EFFECT_RULES.slash.durationSeconds,
    );
    const slashTickCount = countStatusDamageTicks(
        "slash",
        STATUS_EFFECT_RULES.slash.durationSeconds * stats.statusDurationMultiplier,
    );
    // The Wiki table's forced-Slash multiplier already includes 0.35 damage
    // and the base six ticks. Resolve its equivalent weighted proc hits, then
    // use the calculator's Slash tick seed so elemental/physical mods do not
    // accidentally increase Bleed damage.
    const forcedSlashProcEquivalentHits = slashCoefficient > 0 && baseSlashTickCount > 0
        ? parameters.totalSlashProcMultiplier / (slashCoefficient * baseSlashTickCount)
        : 0;
    const forcedSlashDamage =
        stats.slashDotTickDamagePerProc * forcedSlashProcEquivalentHits * slashTickCount;
    const averageHit = directDamage + forcedSlashDamage;
    return {
        directDamage,
        forcedSlashDamage,
        forcedSlashProcEquivalentHits,
        slashTickCount,
        averageHit,
        averageDps: averageHit * stats.fireRate / parameters.baseComboLengthSeconds,
        expectedHitDamageMultiplier,
    };
}

function collapsePrimaryElements(entries: Array<{ type: DamageKey; value: number; order: number }>) {
    const merged = new Map<DamageKey, { value: number; order: number }>();
    for (const entry of entries) {
        const existing = merged.get(entry.type);
        if (existing) {
            existing.value += entry.value;
            existing.order = Math.min(existing.order, entry.order);
        } else {
            merged.set(entry.type, { value: entry.value, order: entry.order });
        }
    }
    return [...merged.entries()]
        .map(([type, meta]) => ({ type, value: meta.value, order: meta.order }))
        .sort((a, b) => a.order - b.order);
}

function combineElementQueue(queue: Array<{ type: DamageKey; value: number; order: number }>) {
    const out = emptyBreakdown();
    const collapsed = collapsePrimaryElements(queue);
    let i = 0;
    while (i < collapsed.length) {
        const current = collapsed[i];
        const next = collapsed[i + 1];
        if (next) {
            const combo = COMBINED_ELEMENTS[`${current.type}+${next.type}`];
            if (combo) {
                out[combo] += current.value + next.value;
                i += 2;
                continue;
            }
        }
        out[current.type] += current.value;
        i += 1;
    }
    return out;
}

function totalDamageOf(breakdown: Record<DamageKey, number>) {
    return DAMAGE_KEYS.reduce((sum, key) => sum + breakdown[key], 0);
}

function scaleForStacks(stacks: number, first: number, additional: number, cap: number): number {
    if (stacks <= 0) return 0;
    if (stacks <= 1) return first * stacks;
    return Math.min(cap, first + additional * (stacks - 1));
}

function scaleLinearCap(stacks: number, perStack: number, cap: number): number {
    if (stacks <= 0) return 0;
    return Math.min(cap, stacks * perStack);
}

export function estimateConditionalUptime(
    conditional: ConditionalEffect,
    fireRate: number,
    magazineSize: number,
    state: ConditionalState = DEFAULT_CONDITIONAL_STATE,
    context: ConditionalStackEstimationContext = {},
): number {
    if (conditional.requiresEximusTarget && context.isEximusTarget !== true) return 0;
    if (conditional.trigger === "whileTargetHasStatus") {
        const statuses = state.externalStatusTypes ?? [];
        const requiredStatus = conditional.requiredTargetStatusType;
        if (!requiredStatus || !statuses.includes(requiredStatus)) return 0;
        // Lifted and Knockdown are mutually exclusive. Accommodate raw/imported
        // state as well as the normalized status selector used by the UI.
        if (requiredStatus === "lifted" && statuses.lastIndexOf("knockdown") > statuses.lastIndexOf("lifted")) return 0;
        return 1;
    }
    if (conditional.trigger === "whileNoEnemyWithinRange") {
        const targetDistance = state.targetDistanceMeters;
        const minimumDistance = conditional.minimumTargetDistanceMeters ?? 0;
        return Number.isFinite(targetDistance) && (targetDistance ?? 0) > minimumDistance ? 1 : 0;
    }
    if (state.mode === "initial") return 0;
    if (state.mode === "fullyStacked") return 1;
    if (state.mode === "custom") return Math.max(0, state.externalStacks ?? 0) > 0 ? 1 : 0;

    let uptime = 0;
    switch (conditional.trigger) {
        case "onAbilityCast":
            // Ability choice and cast cadence depend on the user's frame/build;
            // do not invent a general combat uptime for a weapon-only planner.
            uptime = 0;
            break;
        case "whileAiming":
            uptime = AIMING_UPTIME_ASSUMPTION;
            break;
        case "whileAirborne":
            // No general airborne uptime is documented or reasonable to assume.
            // The user can activate it with a fully stacked or custom state.
            uptime = 0;
            break;
        case "whileAimGliding":
            // Aim Glide is a short, movement-specific state; do not equate it
            // with ordinary ADS or assume a general encounter uptime.
            uptime = 0;
            break;
        case "whileInvisible":
            // Invisibility is Warframe- and encounter-dependent, so realistic
            // weapon scenarios need an explicit custom/fully-stacked state.
            uptime = 0;
            break;
        case "whileWallLatched":
            // Wall-latch duration depends on player movement; the app does not
            // infer a general uptime from the selected weapon or target.
            uptime = 0;
            break;
        case "afterJumpLanding":
            // The jump landing is a Warframe input event; do not assume how
            // often the player refreshes Motus Setup during a weapon encounter.
            uptime = 0;
            break;
        case "onReload":
        case "onReloadFromEmpty": {
            const magTime = magazineSize / Math.max(0.0001, fireRate);
            uptime = conditional.durationSeconds > 0 ? Math.min(1, conditional.durationSeconds / Math.max(0.0001, magTime)) : 1;
            break;
        }
        case "onKill":
            // With a supplied target cadence, the stack estimator includes
            // the fraction of each kill interval for which the buff is active.
            uptime = Number.isFinite(context.expectedKillRatePerSecond)
                ? 1
                : ON_KILL_UPTIME_ASSUMPTION;
            break;
        case "onOcucorTendrilKill":
            // Tendril bonuses remain active until the Ocucor magazine is reloaded
            // or emptied. The stack estimate below supplies the ramp approximation.
            uptime = 1;
            break;
        case "onHeadshot":
            {
                if ((conditional.minimumHeadshotPellets ?? 1) > 1) {
                    // A direct-hit headshot share does not describe pellet-to-head
                    // overlap. Keep this trigger inactive in Realistic until the
                    // five-pellet probability is modeled; Custom/Fully Stacked
                    // states are handled above as an explicit active-buff snapshot.
                    uptime = 0;
                    break;
                }
                const headshotRate = normalizeHitShare(context.headshotHitRate);
                const expectedHeadshots = Math.max(0, fireRate) * headshotRate * Math.max(0, conditional.durationSeconds);
                uptime = conditional.durationSeconds > 0
                    ? probabilityAtLeastOnePoissonArrival(expectedHeadshots)
                    : headshotRate;
            }
            break;
        case "onHeadshotKill":
        case "onWeakPointKill":
            {
                const headshotRate = normalizeHitShare(context.headshotHitRate);
                const expectedKillRatePerSecond = context.expectedKillRatePerSecond;
                const expectedHeadshotKills = Number.isFinite(expectedKillRatePerSecond)
                    ? Math.max(0, expectedKillRatePerSecond ?? 0) * headshotRate * Math.max(0, conditional.durationSeconds)
                    : 0;
                uptime = headshotRate <= 0
                    ? 0
                    : Number.isFinite(expectedKillRatePerSecond) && conditional.durationSeconds > 0
                        ? probabilityAtLeastOnePoissonArrival(expectedHeadshotKills)
                        : ON_HEADSHOT_KILL_UPTIME_ASSUMPTION * headshotRate;
            }
            break;
        case "onHit":
            uptime = ON_HIT_UPTIME_ASSUMPTION;
            break;
        case "onNonCriticalNoStatusHit":
            // The trigger-specific stack model below supplies its expected active-stack count.
            uptime = 1;
            break;
        case "onPunchThroughHit":
            uptime = ON_HIT_UPTIME_ASSUMPTION * 0.45;
            break;
        case "onWeakPointHit":
            {
                const mean = Math.max(0, context.weakPointHitRatePerSecond ?? 0) * Math.max(0, conditional.durationSeconds);
                uptime = conditional.durationSeconds > 0
                    ? probabilityAtLeastOnePoissonArrival(mean)
                    : 0;
            }
            break;
        case "onMeleeKill":
        case "onKillOrAssist":
            uptime = ON_KILL_UPTIME_ASSUMPTION;
            break;
        case "onConsecutiveThrow":
            uptime = 0.45;
            break;
    }
    if (conditional.requiresAiming) uptime *= AIMING_UPTIME_ASSUMPTION;
    return Math.max(0, Math.min(1, uptime));
}

/** Probability that an attack group has at least one projectile and every projectile is noncritical and statusless. */
export function estimateNonCriticalNoStatusHitGroupProbability(
    critChance: number,
    statusChance: number,
    multishot: number,
): number {
    const chance = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    const noCritAndNoStatusPerProjectile = (1 - chance(critChance)) * (1 - chance(statusChance));
    const projectileCount = Number.isFinite(multishot) ? Math.max(0, multishot) : 0;
    if (projectileCount <= 0) return 0;

    const guaranteedProjectiles = Math.floor(projectileCount);
    const fractionalProjectile = projectileCount - guaranteedProjectiles;
    if (guaranteedProjectiles === 0) return fractionalProjectile * noCritAndNoStatusPerProjectile;
    return Math.pow(noCritAndNoStatusPerProjectile, guaranteedProjectiles) * (
        1 - fractionalProjectile + fractionalProjectile * noCritAndNoStatusPerProjectile
    );
}

/**
 * Time-average stack count for Poisson-arriving hits that add one stack and,
 * after each full duration without a hit, remove one stack and restart the timer.
 */
function estimateDecayingHitStackCount(ratePerSecond: number, durationSeconds: number, maxStacks: number): number {
    const stackCap = Math.max(0, Math.floor(Number.isFinite(maxStacks) ? maxStacks : 0));
    const rate = Math.max(0, Number.isFinite(ratePerSecond) ? ratePerSecond : 0);
    const duration = Math.max(0, Number.isFinite(durationSeconds) ? durationSeconds : 0);
    if (stackCap === 0 || rate === 0 || duration === 0) return 0;
    const intervalRate = rate * duration;
    if (!Number.isFinite(intervalRate) || intervalRate >= 40) return stackCap;

    const noHitForDuration = Math.exp(-intervalRate);
    const hitWithinDuration = -Math.expm1(-intervalRate);
    if (stackCap === 1) return hitWithinDuration;
    if (stackCap === 2) {
        const denominator = 1 - noHitForDuration + noHitForDuration * noHitForDuration;
        const oneStackAtAnEvent = (noHitForDuration * noHitForDuration) / denominator;
        const twoStacksAtAnEvent = (1 - noHitForDuration) / denominator;
        return hitWithinDuration * (oneStackAtAnEvent + twoStacksAtAnEvent * (2 + noHitForDuration));
    }
    if (stackCap === 3) {
        const noHitSquared = noHitForDuration * noHitForDuration;
        const denominator = 1 - 2 * noHitForDuration + 2 * noHitSquared;
        const oneStackAtAnEvent = (noHitSquared * noHitForDuration) / denominator;
        const twoStacksAtAnEvent = (noHitSquared * hitWithinDuration) / denominator;
        const threeStacksAtAnEvent = (hitWithinDuration * hitWithinDuration) / denominator;
        const expectedStackRewardPerInterval =
            oneStackAtAnEvent +
            twoStacksAtAnEvent * (2 + noHitForDuration) +
            threeStacksAtAnEvent * (3 + 2 * noHitForDuration + noHitSquared);
        return Math.max(0, Math.min(stackCap, hitWithinDuration * expectedStackRewardPerInterval));
    }

    const transition = Array.from({ length: stackCap + 1 }, () => new Array<number>(stackCap + 1).fill(0));
    for (let currentStacks = 1; currentStacks <= stackCap; currentStacks++) {
        for (let decayCount = 0; decayCount < currentStacks; decayCount++) {
            const nextStacks = Math.min(stackCap, currentStacks - decayCount + 1);
            transition[currentStacks][nextStacks] += hitWithinDuration * Math.pow(noHitForDuration, decayCount);
        }
        transition[currentStacks][1] += Math.pow(noHitForDuration, currentStacks);
    }

    let eventStackDistribution = new Array<number>(stackCap + 1).fill(0);
    eventStackDistribution[1] = 1;
    for (let iteration = 0; iteration < 64; iteration++) {
        const nextDistribution = new Array<number>(stackCap + 1).fill(0);
        for (let currentStacks = 1; currentStacks <= stackCap; currentStacks++) {
            for (let nextStacks = 1; nextStacks <= stackCap; nextStacks++) {
                nextDistribution[nextStacks] += eventStackDistribution[currentStacks] * transition[currentStacks][nextStacks];
            }
        }
        const difference = nextDistribution.reduce((sum, probability, stacks) =>
            sum + Math.abs(probability - eventStackDistribution[stacks]), 0);
        eventStackDistribution = nextDistribution;
        if (difference < 1e-13) break;
    }

    // A Poisson inter-hit gap spends E[min(G-kT, T)] in stack k:
    // exp(-rate*kT) * (1-exp(-rate*T)) / rate. Multiplying the reward per gap
    // by the event rate converts it to a time-average stack count.
    let rewardPerGapTimesRate = 0;
    for (let currentStacks = 1; currentStacks <= stackCap; currentStacks++) {
        let stackReward = 0;
        for (let decayCount = 0; decayCount < currentStacks; decayCount++) {
            stackReward += (currentStacks - decayCount) * Math.pow(noHitForDuration, decayCount);
        }
        rewardPerGapTimesRate += eventStackDistribution[currentStacks] * stackReward;
    }
    return Math.max(0, Math.min(stackCap, hitWithinDuration * rewardPerGapTimesRate));
}

/**
 * Long-run stack count for kills on a deterministic sequence of identical
 * targets. Most Galvanized buffs lose one stack after a full duration without
 * a kill, then reset the timeout. If each target dies before that timeout,
 * successive kills reach and maintain the stack cap; if the gap is longer,
 * one stack is active for only the duration portion of each kill interval.
 */
export function estimateDeterministicKillStackCount(ratePerSecond: number, durationSeconds: number, maxStacks: number): number {
    const stackCap = Math.max(0, Math.floor(Number.isFinite(maxStacks) ? maxStacks : 0));
    const rate = Math.max(0, Number.isFinite(ratePerSecond) ? ratePerSecond : 0);
    const duration = Math.max(0, Number.isFinite(durationSeconds) ? durationSeconds : 0);
    if (stackCap === 0 || rate === 0 || duration === 0) return 0;
    if (rate * duration > 1) return stackCap;
    return Math.max(0, Math.min(1, rate * duration));
}

export interface ConditionalStackEstimationContext {
    /** Per-attack probability that the entire multishot group meets this trigger's hit condition. */
    qualifyingHitGroupProbability?: number;
    /** Effective qualifying attack rate when conditional fire-rate effects are already included. */
    qualifyingHitRatePerSecond?: number;
    /** Expected weapon kills per second against repeated identical targets. */
    expectedKillRatePerSecond?: number;
    /** Player's assumed share of direct hits that land on a headshot location. */
    headshotHitRate?: number;
    /** Whether the selected target's modeled head is a weak point. */
    headIsWeakPoint?: boolean;
    /** Expected qualifying weak-point projectile hits per second in the modeled attack. */
    weakPointHitRatePerSecond?: number;
    /** False when the selected attack row is an alternate fire mode. */
    isPrimaryFire?: boolean;
    /** Whether the selected target is an Eximus for target-class-gated effects. */
    isEximusTarget?: boolean;
}

function estimateCappedPoissonCount(mean: number, cap: number): number {
    const normalizedCap = Math.max(0, Math.floor(Number.isFinite(cap) ? cap : 0));
    const normalizedMean = Math.max(0, Number.isFinite(mean) ? mean : 0);
    if (normalizedCap === 0 || normalizedMean === 0) return 0;
    if (normalizedMean >= normalizedCap * 8) return normalizedCap;
    let probability = Math.exp(-normalizedMean);
    let cumulativeProbability = probability;
    let expectedCount = 0;
    for (let count = 1; count < normalizedCap; count++) {
        probability *= normalizedMean / count;
        cumulativeProbability += probability;
        expectedCount += count * probability;
    }
    return Math.min(normalizedCap, expectedCount + normalizedCap * (1 - cumulativeProbability));
}

function estimateConditionalStackFactor(
    conditional: ConditionalEffect,
    fireRate: number,
    _magazineSize: number,
    state: ConditionalState = DEFAULT_CONDITIONAL_STATE,
    context: ConditionalStackEstimationContext = {},
): number {
    if (conditional.requiresEximusTarget && context.isEximusTarget !== true) return 0;
    if (conditional.trigger === "whileTargetHasStatus" || conditional.trigger === "whileNoEnemyWithinRange") return 1;
    if (state.mode === "initial") return 0;
    if (state.mode === "fullyStacked") return Math.max(1, conditional.maxStacks ?? 1);
    if (state.mode === "custom") {
        return Math.max(0, Math.min(conditional.maxStacks ?? 1, state.externalStacks ?? 0));
    }
    const isWeakPointTrigger = conditional.trigger === "onWeakPointHit" || conditional.trigger === "onWeakPointKill";
    if (isWeakPointTrigger && context.headIsWeakPoint !== true) return 0;
    if (conditional.requiresPrimaryFire && context.isPrimaryFire === false) return 0;
    if (conditional.trigger === "onNonCriticalNoStatusHit") {
        const qualifyingHitGroupProbability = Math.max(0, Math.min(1, context.qualifyingHitGroupProbability ?? 0));
        return estimateDecayingHitStackCount(
            Number.isFinite(context.qualifyingHitRatePerSecond)
                ? Math.max(0, context.qualifyingHitRatePerSecond ?? 0)
                : Math.max(0, fireRate) * qualifyingHitGroupProbability,
            conditional.durationSeconds,
            conditional.maxStacks,
        );
    }
    if (
        conditional.trigger === "onKill" &&
        Number.isFinite(context.expectedKillRatePerSecond)
    ) {
        return estimateDeterministicKillStackCount(
            Math.max(0, context.expectedKillRatePerSecond ?? 0),
            conditional.durationSeconds,
            conditional.maxStacks,
        );
    }
    if (conditional.trigger === "onWeakPointHit") {
        const arrivalRate = Math.max(0, context.weakPointHitRatePerSecond ?? 0);
        const mean = arrivalRate * Math.max(0, conditional.durationSeconds);
        const activeProbability = conditional.durationSeconds > 0
            ? probabilityAtLeastOnePoissonArrival(mean)
            : 0;
        if (activeProbability <= 0) return 0;
        // Pain Points' Wiki says all stacks expire together when the latest
        // stack expires. At a random time, its active count is therefore the
        // capped number of qualifying hits in the preceding duration window.
        return estimateCappedPoissonCount(mean, conditional.maxStacks) / activeProbability;
    }
    if ((conditional.maxStacks ?? 1) <= 1) return 1;

    switch (conditional.trigger) {
        case "onKill":
        case "onMeleeKill":
        case "onKillOrAssist":
            return Math.max(1, conditional.maxStacks * 0.7);
        case "onOcucorTendrilKill":
            // Shared realistic heuristic: assume 70% of the four persistent
            // tendril stacks on average; kill cadence and magazine resets are
            // not simulated.
            return Math.max(0, Math.min(conditional.maxStacks, conditional.maxStacks * 0.7));
        case "onHeadshotKill":
        case "onWeakPointKill":
            {
                const expectedKillRatePerSecond = context.expectedKillRatePerSecond;
                if (!Number.isFinite(expectedKillRatePerSecond) || conditional.durationSeconds <= 0) {
                    return Math.max(1, conditional.maxStacks * 0.5);
                }
                const headshotRate = normalizeHitShare(context.headshotHitRate);
                const mean = Math.max(0, expectedKillRatePerSecond ?? 0) * headshotRate * conditional.durationSeconds;
                const activeProbability = probabilityAtLeastOnePoissonArrival(mean);
                return activeProbability > 0
                    ? estimateCappedPoissonCount(mean, conditional.maxStacks) / activeProbability
                    : 0;
            }
        case "onHit":
        case "onConsecutiveThrow": {
            const expected = fireRate * Math.max(0.25, conditional.durationSeconds || 0.25) * HIT_RATE_ASSUMPTION;
            return Math.max(1, Math.min(conditional.maxStacks, expected * 0.85));
        }
        default:
            return 1;
    }
}

export { estimateConditionalStackFactor };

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
