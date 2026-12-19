import type {
    IntrinsicDamagePerStatusMode,
    WeaponAttackLingeringDamageRule,
    WeaponAttackMaximumRangeBehavior,
    WeaponEntry,
    WeaponUniqueStatusType,
} from "../catalog/weaponCatalog";
import { isBurstTriggerType } from "../catalog/weaponRules";
import type { ModEffect, NonCriticalHitDamageProc, PrimaryDamageElement } from "../catalog/modCatalog";
import { DAMAGE_TYPES, type DamageType, type StatusDamageType } from "./damageRuleset";
import { type SentientIncisionDamageType } from "./sentientIncision";
import { type ExternalStatusType } from "./uniqueStatusRules";

export type DamageKey = DamageType;

export const EMPTY_EXTERNAL_STATUS_TYPE_SET: ReadonlySet<ExternalStatusType> = new Set();

export const EMPTY_WEAPON_UNIQUE_STATUS_TYPES: readonly WeaponUniqueStatusType[] = [];

export const MAX_EXACT_NONCRITICAL_PROC_OUTCOMES = 4_096;

export const DAMAGE_KEYS: DamageKey[] = [...DAMAGE_TYPES];

// Preserve the Wiki's HCET order for innate primary elements. For Kuva/Tenet
// weapons this places the earlier of the weapon and progenitor elements
// second-to-last, with the later HCET element last in the combination queue.
// https://wiki.warframe.com/w/Damage
const PRIMARY_ELEMENT_ORDER: readonly PrimaryDamageElement[] = ["heat", "cold", "electricity", "toxin"];

export const PRIMARY_ELEMENTS: DamageKey[] = [...PRIMARY_ELEMENT_ORDER];

const NORMALIZED_PRIMARY_ELEMENT_ORDER_CACHE = new WeakMap<
    readonly PrimaryDamageElement[],
    readonly PrimaryDamageElement[]
>();

export function getNormalizedPrimaryElementOrder(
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

export function getMaximumEffectNumber(
    effects: readonly (ModEffect | null)[],
    key: MaximumEffectNumberKey,
): number {
    let maximum = 0;
    for (const effect of effects) {
        maximum = Math.max(maximum, effect?.[key] ?? 0);
    }
    return maximum;
}

export const COMBINED_ELEMENTS: Record<string, DamageKey> = {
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

export const SEMI_AUTOMATIC_FIRE_RATE_CAP = 10;

/** Resolve burst timing from the same rate modifiers used for the displayed fire rate. */
export function getModdedBurstTiming(weapon: WeaponEntry, rateBonus: number) {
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

export interface HitDamageMultiplierOutcome {
    multiplier: number;
    probability: number;
    /** Conditional DoT seed multipliers for this hit, before weapon/target seed terms. */
    dotDamageMultiplierByType?: Partial<Record<StatusDamageType, number>>;
}

export type HitDamageMultiplierOutcomeWithDotCrit = HitDamageMultiplierOutcome & {
    dotCriticalDamageMultiplier: number;
};

export const DOT_STATUS_DAMAGE_KEY_ORDER: readonly StatusDamageType[] = [
    "blast", "electricity", "gas", "heat", "slash", "toxin",
];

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
