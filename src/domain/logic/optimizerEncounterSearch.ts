import type { WeaponEntry } from "../catalog/weaponCatalog";
import type { ModEntry, ModEffect, PrimaryDamageElement } from "../catalog/modCatalog";
import { getArcaneEffectAtRank } from "./arcaneEffects";
import type { Candidate } from "./optimizerCapacityAndSlots";
import {
    assignModsToSlots,
    chooseCandidateCombos,
    chooseIndexCombos,
    fitsCapacity,
    fitsReassignableCapacity,
    getBeamStateSignature,
    hasPrimaryElementContribution,
    minimizePolaritiesByCapacity,
} from "./optimizerCapacityAndSlots";
import type { OptimizeGoal, OptimizerOptions, TargetProfileOverride } from "./optimizerTargetProfiles";
import {
    FIXED_WINDOW_DPS_SECONDS,
    getTargetProfileAssumptions,
    isFiniteEncounterGoal,
    isFiniteWindowDpsGoal,
    normalizeArcaneEffect,
} from "./optimizerTargetProfiles";
import {
    expectedEncounterScoreForEffects,
    isFiniteObjectiveBetter,
    optimizeArcaneSlot,
    scoreSlots,
} from "./optimizerScoring";

export const EXPECTED_ENCOUNTER_SEED_LIMIT = 12;

// Fixed-window scoring depends on finite status timing more than its fast proxy
// captures. Exact-score more proxy-diverse finalists without widening the beam.
export const WINDOW_DPS_ENCOUNTER_SEED_LIMIT = 24;

export const ENCOUNTER_REFINE_CANDIDATE_LIMIT = 40;

const WINDOW_DPS_EXTRA_CANDIDATE_LIMIT = 8;

// Shield/Overguard Expected TTK profiles retain additional elemental and
// status-effect proposals whose finite pool interactions can be understated by
// the sustained-damage proxy.
const ENCOUNTER_TTK_DEFENSE_EXTRA_CANDIDATE_LIMIT = 8;

const ENCOUNTER_TTK_DEFENSE_TRANSITION_PROPOSAL_LIMIT = 12;

export const ENCOUNTER_TTK_PURE_ELEMENT_TRANSITION_LIMIT = 12;

export const ENCOUNTER_TTK_CRITICAL_STATUS_TRANSITION_LIMIT = 16;

const ENCOUNTER_TTK_CRITICAL_STATUS_ALTERNATIVES_PER_TRANSITION = 4;

export const ENCOUNTER_REFINE_REMOVAL_LIMIT = 8;

const ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT = 8;

export const ENCOUNTER_MAGNETIC_DEFENSE_FACTION_CANDIDATE_LIMIT = 4;

export const ENCOUNTER_REFINE_PROXY_SHORTLIST = 10;

export const ENCOUNTER_RANK_REALLOCATION_PROXY_SHORTLIST = 24;

const ENCOUNTER_REFINE_ELEMENT_TRANSITION_LIMIT = 4;

const ENCOUNTER_REFINE_ELEMENT_THEME_LIMIT = 4;

const ENCOUNTER_SLOT_ALTERNATIVE_LIMIT = 8;

const WINDOW_DPS_SAME_FAMILY_SLOT_ALTERNATIVE_LIMIT = 2;

const ENCOUNTER_REFINE_PASSES = 6;

// Expected TTK can need additional chained one-mod improvements after a
// proxy-led seed converges; keep a bounded reserve of improvement passes.
export const ENCOUNTER_TTK_REFINE_PASSES = 9;

// The Laetum fixed-window fixture reaches its best one-mod neighborhood on pass seven.
const ENCOUNTER_WINDOW_DPS_REFINE_PASSES = 9;

// After proxy-led refinement, exact-scan the full legal one-mod neighborhood
// until it stalls. The small cap bounds latency if successive swaps keep moving.
const WINDOW_DPS_EXACT_NEIGHBOR_PASSES = 4;

const ENCOUNTER_PAIR_ELEMENTAL_STATUS_TEMPO_RESERVE = 1;

const ENCOUNTER_PAIR_TTK_ELEMENTAL_STATUS_CRITICAL_RESERVE = 8;

const ENCOUNTER_TTK_FACTION_BASE_TRANSITION_RESERVE = 2;

// Mixed-pool TTK encounters can have valleys that require replacing several
// mod families at once. Keep this rescue bounded to a small family-diverse pool.
const ENCOUNTER_TTK_MULTI_SWAP_SIZE = 4;

export const ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT = 6;

export const ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT = 48;

export const ENCOUNTER_TTK_MULTI_SWAP_MIN_ATTACKS = 2;

const ENCOUNTER_TTK_MULTI_SWAP_STATUS_DURATION_ELEMENT_RESERVE_LIMIT = 24;

const ENCOUNTER_TTK_MULTI_SWAP_STATUS_DURATION_ELEMENT_TAIL_RESERVE_LIMIT = 36;

// Close every Expected TTK build against its exact legal one-mod neighborhood.
// Repeat after improvements so the final returned list is locally stable.
export const ENCOUNTER_TTK_FINAL_EXACT_NEIGHBOR_PASSES = 8;

export const ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT = 14;

// Pool-target fixed-window searches keep a 19-candidate family sweep and one
// extra candidate for a complementary multishot option.
const ENCOUNTER_WINDOW_DPS_PAIR_FIRST_ROUND_LIMIT = ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT + 5;

const ENCOUNTER_WINDOW_DPS_PAIR_CANDIDATE_POOL_LIMIT = ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT + 6;

const ENCOUNTER_PAIR_CANDIDATES_PER_FAMILY = 2;

const ENCOUNTER_PAIR_INCOMING_VARIANT_GROUP_LIMIT = 16;

const ENCOUNTER_PAIR_STATUS_TAIL_RESERVE = 4;

const WINDOW_DPS_SAME_FAMILY_PAIR_RESERVE = 3;

const ENCOUNTER_PAIR_FACTION_CRITICAL_BASE_RESERVE = 1;

const ENCOUNTER_PAIR_FACTION_STATUS_CHANCE_RESERVE = 1;

const ENCOUNTER_PAIR_FACTION_ELEMENTAL_STATUS_RESERVE = 1;

const ENCOUNTER_PAIR_MAGNETIC_HEAT_STATUS_RESERVE = 1;

const ENCOUNTER_PAIR_STATUS_CRITICAL_ELEMENTAL_RESERVE = 12;

const ENCOUNTER_PAIR_ELEMENTAL_STATUS_BASE_CRITICAL_RESERVE = 1;

const ENCOUNTER_PAIR_CRITICAL_FIRE_RATE_FACTION_RESERVE = 4;

const ENCOUNTER_PAIR_CRITICAL_MULTISHOT_ELEMENTAL_STATUS_RESERVE = 4;

const ENCOUNTER_PAIR_MULTISHOT_ELEMENTAL_STATUS_RESERVE = 8;

const ENCOUNTER_PAIR_BASE_REFINE_CANDIDATE_LIMIT = 33;

export const ENCOUNTER_PAIR_REFINE_CANDIDATE_LIMIT = ENCOUNTER_PAIR_BASE_REFINE_CANDIDATE_LIMIT +
    ENCOUNTER_PAIR_STATUS_TAIL_RESERVE + ENCOUNTER_PAIR_FACTION_CRITICAL_BASE_RESERVE;

const ENCOUNTER_WINDOW_DPS_PAIR_REFINE_CANDIDATE_LIMIT = ENCOUNTER_PAIR_REFINE_CANDIDATE_LIMIT +
    ENCOUNTER_PAIR_FACTION_STATUS_CHANCE_RESERVE +
    ENCOUNTER_PAIR_FACTION_ELEMENTAL_STATUS_RESERVE + ENCOUNTER_PAIR_MAGNETIC_HEAT_STATUS_RESERVE +
    ENCOUNTER_PAIR_STATUS_CRITICAL_ELEMENTAL_RESERVE +
    ENCOUNTER_PAIR_ELEMENTAL_STATUS_BASE_CRITICAL_RESERVE +
    ENCOUNTER_PAIR_CRITICAL_FIRE_RATE_FACTION_RESERVE +
    ENCOUNTER_PAIR_CRITICAL_MULTISHOT_ELEMENTAL_STATUS_RESERVE +
    ENCOUNTER_PAIR_MULTISHOT_ELEMENTAL_STATUS_RESERVE +
    WINDOW_DPS_SAME_FAMILY_PAIR_RESERVE;

export const ARCANE_MOD_JOINT_REFINE_PASSES = 3;

export const ARCANE_MOD_JOINT_PROXY_SHORTLIST_LIMIT = 8;

const ARCANE_MOD_JOINT_EXACT_SHORTLIST_LIMIT = 12;

const ARCANE_MOD_JOINT_PRE_EQUIPPED_SHORTLIST_LIMIT = 2;

const ARCANE_MOD_JOINT_SMALL_POOL_PROXY_SHORTLIST_LIMIT = 4;

const ENCOUNTER_PRIMARY_ELEMENT_COMBINATIONS: Record<string, string> = {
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

/**
 * Coarse output-family key for refinement diversity. The score still comes from
 * calculateBuild/finite encounter; this key only keeps distinct elemental paths
 * from being discarded by the sustained-damage proxy shortlist.
 */
function expectedEncounterElementTheme(
    weapon: WeaponEntry,
    slots: (ModEntry | null)[],
    ranks: number[],
): string {
    const primaryElements: string[] = [];
    const directCombinedElements = new Set<string>();
    const addPrimary = (type: string) => {
        if (!primaryElements.includes(type)) primaryElements.push(type);
    };
    const addEffectElements = (effect: Partial<ModEffect>) => {
        const preferredOrder = [...new Set(effect.primaryElementOrder ?? [])];
        const elementOrder: PrimaryDamageElement[] = [
            ...preferredOrder,
            ...(["heat", "cold", "electricity", "toxin"] as const).filter(
                (type) => !preferredOrder.includes(type),
            ),
        ];
        for (const type of elementOrder) {
            if ((effect[`${type}Bonus` as keyof ModEffect] as number | undefined ?? 0) > 0) {
                addPrimary(type);
            }
        }
        if ((effect.blastBonus ?? 0) > 0) directCombinedElements.add("blast");
        if ((effect.gasBonus ?? 0) > 0) directCombinedElements.add("gas");
        if ((effect.magneticBonus ?? 0) > 0) directCombinedElements.add("magnetic");
        if ((effect.viralBonus ?? 0) > 0) directCombinedElements.add("viral");
        if ((effect.corrosiveBonus ?? 0) > 0) directCombinedElements.add("corrosive");
        if ((effect.radiationBonus ?? 0) > 0) directCombinedElements.add("radiation");
    };

    for (let index = 0; index < slots.length; index++) {
        const mod = slots[index];
        if (!mod) continue;
        const rank = ranks[index] ?? mod.fusionLimit;
        const effect = mod.effectsByRank[rank] ?? mod.effect;
        addEffectElements(effect);
        for (const conditional of effect.conditionalEffects ?? []) addEffectElements(conditional.stats);
    }
    // Damage Calculation appends innate primary elements after slotted elements.
    if (weapon.damage.heat > 0) addPrimary("heat");
    if (weapon.damage.cold > 0) addPrimary("cold");
    if (weapon.damage.electricity > 0) addPrimary("electricity");
    if (weapon.damage.toxin > 0) addPrimary("toxin");

    const combined = new Set<string>(directCombinedElements);
    for (let index = 0; index < primaryElements.length;) {
        const current = primaryElements[index];
        const next = primaryElements[index + 1];
        const result = next
            ? ENCOUNTER_PRIMARY_ELEMENT_COMBINATIONS[`${current}+${next}`]
            : undefined;
        if (result) {
            combined.add(result);
            index += 2;
        } else {
            combined.add(current);
            index++;
        }
    }
    return [...combined].sort().join("+");
}

/** Exposes the optimizer's elemental diversity key for regression checks. */
export function debugExpectedEncounterElementTheme(
    weapon: WeaponEntry,
    slots: (ModEntry | null)[],
    ranks: number[],
): string {
    return expectedEncounterElementTheme(weapon, slots, ranks);
}

function expectedEncounterElementTransition(
    incoming: ModEntry,
    incomingRank: number,
    outgoing: ModEntry | null,
    outgoingRank: number | undefined,
): string {
    if (!outgoing) return "";
    const getSinglePrimaryType = (mod: ModEntry, rank: number | undefined): string => {
        const effect = mod.effectsByRank[rank ?? mod.fusionLimit] ?? mod.effect;
        const types = ["heat", "cold", "electricity", "toxin"].filter((type) =>
            (effect[`${type}Bonus` as keyof ModEffect] as number | undefined ?? 0) > 0,
        );
        return types.length === 1 ? types[0] : "";
    };
    const incomingType = getSinglePrimaryType(incoming, incomingRank);
    const outgoingType = getSinglePrimaryType(outgoing, outgoingRank);
    return incomingType && outgoingType ? `${incomingType}>${outgoingType}` : "";
}

function hasMagneticDefensePool(
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | null | undefined,
): boolean {
    const target = getTargetProfileAssumptions(targetFaction, targetProfileOverride);
    return target.shields > 0 || target.overguard > 0;
}

function expectedEncounterCandidateFamilies(candidate: Candidate): string[] {
    const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
    const effects: Array<Partial<ModEffect>> = [effect, ...(effect.conditionalEffects ?? []).map((entry) => entry.stats)];
    const has = (...keys: Array<keyof ModEffect>) => effects.some((entry) => keys.some((key) =>
        Number(entry[key] ?? 0) !== 0,
    ));
    const families: string[] = [];
    if (effects.some((entry) =>
        (Number(entry.fireRateBonus ?? 0) > 0 || Number(entry.chargeRateBonus ?? 0) > 0 || Number(entry.attackSpeedBonus ?? 0) > 0) &&
        Number(entry.damageBonus ?? 0) < 0,
    )) families.push("tempo-damage-tradeoff");
    const hasConditionalReloadFireRate = (effect.conditionalEffects ?? []).some((conditional) =>
        conditional.trigger === "onReload" && Number(conditional.stats.fireRateBonus ?? 0) !== 0,
    );
    if (hasConditionalReloadFireRate) families.push("reload-fire-rate");
    const hasElementalDamage = has(
        "heatBonus", "coldBonus", "electricityBonus", "toxinBonus", "blastBonus", "gasBonus",
        "magneticBonus", "viralBonus", "corrosiveBonus", "radiationBonus", "voidBonus", "tauBonus",
    );
    if (hasElementalDamage) {
        families.push("elemental");
    }
    const statusRelevant = has(
        "statusChanceBonus", "areaDamageStatusChanceBonus", "comboStatusChanceBonus", "finalStatusChanceBonus", "statusDamageBonus", "dreadfulKillshotDamageAndStatusPer75Health",
        "targetStatusDamageVulnerabilityBonus",
        "independentStatusProcChanceByType",
        "directDamagePerStatusBonus", "conditionOverloadDamagePerStatusBonus",
        "impactStatusAppliesMagneticChance", "impactStatusAppliesSlashChance", "critAppliesSlashChance",
    );
    if (has("statusDamageBonus")) families.push("status-damage");
    if (has("statusDurationBonus")) families.push("status-duration");
    if (has("magneticBonus")) {
        families.push("elemental-magnetic");
        if (statusRelevant) families.push("elemental-magnetic-status");
    }
    const primaryElementKeys = [
        ["heat", "heatBonus"],
        ["cold", "coldBonus"],
        ["electricity", "electricityBonus"],
        ["toxin", "toxinBonus"],
    ] as const;
    for (const [element, key] of primaryElementKeys) {
        if (!has(key)) continue;
        families.push(`elemental-${element}`);
        if (statusRelevant) families.push(`elemental-${element}-status`);
        else if (element === "heat") families.push("elemental-heat-direct");
    }
    if (has("multishotBonus", "multishotDamageBonus")) families.push("multishot");
    if (has("shatteringImpactBaseArmorPerHit")) families.push("per-hit-armor-strip");
    if (has("critChanceBonus", "heavyAttackCritChanceBonus", "slideAttackCritChanceBonus", "finalCritChanceBonus", "critMultBonus", "strainInfectionCritDamagePerCyst", "criticalMutationCritChanceAndDamagePerKill", "necrophagicVigorCritChanceAndDamagePer20HealthDrained", "deadlyManeuversHeadshotCritChanceBonus", "finalCritMultiplierBonus", "weakPointCritChanceBonus", "weakPointDamageBonus")) {
        families.push("critical");
    }
    if (has("fireRateBonus", "chargeRateBonus", "fireRateLocked")) families.push("fire-rate");
    if (has("attackSpeedBonus")) families.push("melee-attack-speed");
    if (has("damageBonus", "strainFeverDamagePerCyst", "sentientIncisionDamageBonus", "firstShotMagazineDamageBonus", "nonCriticalHitDamageProcs", "dreadfulKillshotDamageAndStatusPer75Health")) families.push("base-damage");
    if (has("factionDamageBonus")) families.push("faction-damage");
    if (has("nightwatchNapalmEffect")) families.push("weapon-specific-damage");
    if (has(
        "statusChanceBonus", "areaDamageStatusChanceBonus", "comboStatusChanceBonus", "finalStatusChanceBonus", "statusDamageBonus", "dreadfulKillshotDamageAndStatusPer75Health",
        "targetStatusDamageVulnerabilityBonus",
        "independentStatusProcChanceByType",
        "directDamagePerStatusBonus", "conditionOverloadDamagePerStatusBonus",
        "impactStatusAppliesMagneticChance", "impactStatusAppliesSlashChance", "critAppliesSlashChance",
    )) families.push("status");
    if (has("magazineBonus", "magazineCapacityFlatBonus", "reloadSpeedBonus", "ammoEfficiencyBonus", "nextMagazineMultishotPerShot")) {
        families.push("weapon-tempo");
    }
    if (!families.length) families.push("other");
    return families;
}

function hasExpectedEncounterCriticalDamage(candidate: Candidate): boolean {
    const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
    const effects: Array<Partial<ModEffect>> = [effect, ...(effect.conditionalEffects ?? []).map((entry) => entry.stats)];
    return effects.some((entry) =>
        Number(entry.critMultBonus ?? 0) > 0 || Number(entry.finalCritMultiplierBonus ?? 0) > 0,
    );
}

function hasExpectedEncounterStatusChance(candidate: Candidate): boolean {
    const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
    const effects: Array<Partial<ModEffect>> = [effect, ...(effect.conditionalEffects ?? []).map((entry) => entry.stats)];
    return effects.some((entry) =>
        Number(entry.statusChanceBonus ?? 0) > 0 ||
        Number(entry.areaDamageStatusChanceBonus ?? 0) > 0 ||
        Number(entry.comboStatusChanceBonus ?? 0) > 0 ||
        Number(entry.finalStatusChanceBonus ?? 0) > 0,
    );
}

function hasExpectedEncounterDirectDamagePerStatus(candidate: Candidate): boolean {
    const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
    const effects: Array<Partial<ModEffect>> = [effect, ...(effect.conditionalEffects ?? []).map((entry) => entry.stats)];
    return effects.some((entry) =>
        Number(entry.directDamagePerStatusBonus ?? 0) !== 0 ||
        Number(entry.conditionOverloadDamagePerStatusBonus ?? 0) !== 0,
    );
}

function hasExpectedEncounterElementalTempo(candidate: Candidate): boolean {
    const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
    const effects: Array<Partial<ModEffect>> = [effect, ...(effect.conditionalEffects ?? []).map((entry) => entry.stats)];
    const elementalKeys: Array<keyof ModEffect> = [
        "heatBonus", "coldBonus", "electricityBonus", "toxinBonus", "blastBonus", "gasBonus",
        "magneticBonus", "viralBonus", "corrosiveBonus", "radiationBonus", "voidBonus", "tauBonus",
    ];
    const tempoKeys: Array<keyof ModEffect> = ["fireRateBonus", "chargeRateBonus", "attackSpeedBonus"];
    return effects.some((entry) => elementalKeys.some((key) => Number(entry[key] ?? 0) !== 0)) &&
        effects.some((entry) => tempoKeys.some((key) => Number(entry[key] ?? 0) > 0));
}

type CachedEncounterScore = {
    score: number;
    timeToKillSeconds: number | null;
    attacks: number;
};

export function refineBuildByExpectedEncounter(
    weapon: WeaponEntry,
    initialSlots: (ModEntry | null)[],
    initialRanks: number[],
    initialPolarities: string[],
    candidates: Candidate[],
    goal: OptimizeGoal,
    opts: OptimizerOptions,
    extraEffects: (ModEffect | null)[],
    arcaneEffect: Partial<ModEffect> | null,
    capacitySlots: Array<{ mod: ModEntry; rank: number; polarity: string }>,
    expectedEncounterSeeds: Array<{ mods: ModEntry[]; ranks: number[] }> = [],
    passLimitOverride?: number,
    refineAlternateWindowSeeds = true,
    sharedExactCache?: Map<string, CachedEncounterScore>,
): {
    slots: (ModEntry | null)[];
    ranks: number[];
    polarities: string[];
    score: number;
    timeToKillSeconds: number | null;
    candidatesEvaluated: number;
    refined: boolean;
} {
    const {
        targetFaction = "",
        preEquippedEffects = [],
        slotPolarities = [],
        defaultSlotPolarities = slotPolarities,
        allowForma = false,
        capacityConfig,
        lockedSlots = [],
    } = opts;
    const alternateSearchTarget = getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride);
    const hasMixedFiniteDefensePools = [
        alternateSearchTarget.health,
        alternateSearchTarget.shields,
        alternateSearchTarget.overguard,
    ].filter((pool) => pool > 0).length > 1;
    let slots = [...initialSlots];
    let ranks = [...initialRanks];
    let polarities = [...initialPolarities];
    const assignmentPolarities = allowForma ? [...defaultSlotPolarities] : [...slotPolarities];
    while (assignmentPolarities.length < slots.length) assignmentPolarities.push("");
    const defaultPolarities = [...defaultSlotPolarities];
    while (defaultPolarities.length < slots.length) defaultPolarities.push("");

    let currentArcaneEffect = arcaneEffect;
    const makeEffects = (
        mods: (ModEntry | null)[],
        modRanks: number[],
        scoringArcaneEffect: Partial<ModEffect> | null = currentArcaneEffect,
    ) => [
        ...preEquippedEffects,
        ...mods.map((mod, index) => mod
            ? mod.effectsByRank[modRanks[index] ?? mod.fusionLimit] ?? mod.effect
            : null),
        ...extraEffects,
        ...(scoringArcaneEffect ? [normalizeArcaneEffect(scoringArcaneEffect)] : []),
    ];
    const exactCache = sharedExactCache ?? new Map<string, CachedEncounterScore>();
    const exactScore = (
        mods: (ModEntry | null)[],
        modRanks: number[],
        scoringArcaneEffect: Partial<ModEffect> | null = currentArcaneEffect,
    ) => {
        const modSignature = getBeamStateSignature(
            mods.filter((mod): mod is ModEntry => !!mod),
            mods.flatMap((mod, index) => mod ? [modRanks[index]] : []),
            true,
        );
        const key = `${modSignature}::${JSON.stringify(scoringArcaneEffect ?? null)}`;
        const cached = exactCache.get(key);
        if (cached) return cached;
        const evaluated = expectedEncounterScoreForEffects(
            weapon,
            makeEffects(mods, modRanks, scoringArcaneEffect),
            targetFaction,
            opts.targetProfileOverride,
            opts.conditionalState,
            isFiniteWindowDpsGoal(goal) ? FIXED_WINDOW_DPS_SECONDS : undefined,
        );
        // Search only needs the objective and attack count. Retaining the full
        // encounter for every proposal also retains its status and pool reports.
        const compact = {
            score: evaluated.score,
            timeToKillSeconds: evaluated.timeToKillSeconds,
            attacks: evaluated.encounter?.attacks ?? 0,
        };
        exactCache.set(key, compact);
        return compact;
    };
    const selectProposalArcaneEffect = (mods: (ModEntry | null)[], modRanks: number[]) => {
        if (!opts.optimizeArcane || !opts.arcaneCandidates?.length) return currentArcaneEffect;
        const proposalEffects = [
            ...preEquippedEffects,
            ...mods.map((mod, index) => mod
                ? mod.effectsByRank[modRanks[index] ?? mod.fusionLimit] ?? mod.effect
                : null),
            ...extraEffects,
        ];
        const exactFiniteSelection = goal === "timeToKill" && opts.arcaneCandidates.length <= 2 && !preEquippedEffects.length;
        const selection = optimizeArcaneSlot(
            weapon,
            proposalEffects,
            exactFiniteSelection ? goal : "scaling",
            targetFaction,
            opts,
        );
        return selection.arcane
            ? getArcaneEffectAtRank(selection.arcane, selection.rank, opts.warframeArmor, true, {
                warframeMaxEnergy: opts.warframeMaxEnergy,
                warframeEnergyPercent: opts.warframeEnergyPercent,
            })
            : null;
    };

    let current = exactScore(slots, ranks);
    let candidatesEvaluated = 1;
    let refined = false;
    if (goal === "timeToKill" && current.timeToKillSeconds !== null && current.timeToKillSeconds <= 1e-9) {
        return { slots, ranks, polarities, ...current, candidatesEvaluated, refined };
    }
    if (lockedSlots.some(Boolean)) {
        // Locked mods retain their physical positions. Refine only the open
        // slots so finite scoring can still improve a Fill Empty Slots build.
        const chooseLockedArcane = (trialSlots: (ModEntry | null)[], trialRanks: number[]) => {
            if (!opts.optimizeArcane || !opts.arcaneCandidates?.length || opts.arcaneCandidates.length > 2) return currentArcaneEffect;
            const selected = optimizeArcaneSlot(weapon, makeEffects(trialSlots, trialRanks, null), goal, targetFaction, opts);
            return selected.arcane ? getArcaneEffectAtRank(selected.arcane, selected.rank, opts.warframeArmor, true, {
                warframeMaxEnergy: opts.warframeMaxEnergy, warframeEnergyPercent: opts.warframeEnergyPercent,
            }) : null;
        };
        currentArcaneEffect = chooseLockedArcane(slots, ranks);
        current = exactScore(slots, ranks, currentArcaneEffect);
        const lockedMask = opts.lockedSlotMask ?? lockedSlots.map(Boolean);
        const largePool = candidates.length > 24;
        const passes = largePool ? 8 : goal === "timeToKill" ? ENCOUNTER_TTK_FINAL_EXACT_NEIGHBOR_PASSES : WINDOW_DPS_EXACT_NEIGHBOR_PASSES;
        for (let pass = 0; pass < passes; pass++) {
            const selection: { best: { slots: (ModEntry | null)[]; ranks: number[]; polarities: string[]; result: CachedEncounterScore; arcaneEffect: Partial<ModEffect> | null } | null } = { best: null };
            const proposals: Array<{ slots: (ModEntry | null)[]; ranks: number[]; families: string[] }> = [];
            const consider = (trialSlots: (ModEntry | null)[], trialRanks: number[]) => {
                const trialPolarities = allowForma
                    ? minimizePolaritiesByCapacity(defaultPolarities, trialSlots, trialRanks, capacityConfig,
                        capacitySlots, undefined, opts.maxFormaCount, lockedMask).mainPolarities
                    : polarities;
                if (capacityConfig && !fitsCapacity(trialSlots, trialRanks, capacityConfig, trialPolarities, capacitySlots)) return;
                const trialArcane = chooseLockedArcane(trialSlots, trialRanks);
                const result = exactScore(trialSlots, trialRanks, trialArcane);
                candidatesEvaluated++;
                if (isFiniteObjectiveBetter(goal, result, selection.best?.result ?? current)) {
                    selection.best = { slots: trialSlots, ranks: trialRanks, polarities: [...trialPolarities], result, arcaneEffect: trialArcane };
                }
            };
            for (let index = 0; index < slots.length; index++) {
                if (lockedSlots[index] || lockedMask[index]) continue;
                for (let other = index + 1; other < slots.length; other++) {
                    if (lockedSlots[other] || lockedMask[other] || (!slots[index] && !slots[other])) continue;
                    const trialSlots = [...slots];
                    const trialRanks = [...ranks];
                    [trialSlots[index], trialSlots[other]] = [trialSlots[other], trialSlots[index]];
                    [trialRanks[index], trialRanks[other]] = [trialRanks[other], trialRanks[index]];
                    proposals.push({ slots: trialSlots, ranks: trialRanks, families: [] });
                }
                for (const candidate of [null, ...candidates]) {
                    const mod = candidate?.mod ?? null;
                    const rank = candidate?.rank ?? 0;
                    if (slots[index]?.uniqueName === mod?.uniqueName && (!mod || ranks[index] === rank)) continue;
                    if (mod && slots.some((other, otherIndex) => otherIndex !== index && other &&
                        (other.uniqueName === mod.uniqueName || other.incompatibilityGroup === mod.incompatibilityGroup))) continue;
                    const trialSlots = [...slots];
                    const trialRanks = [...ranks];
                    trialSlots[index] = mod;
                    trialRanks[index] = rank;
                    proposals.push({ slots: trialSlots, ranks: trialRanks, families: candidate ? expectedEncounterCandidateFamilies(candidate) : ["removal"] });
                }
            }
            let shortlist = proposals;
            if (largePool && pass < 4 && proposals.length > 48) {
                const base = [...preEquippedEffects, ...extraEffects];
                const legal = proposals.filter((proposal) => {
                    if (!capacityConfig) return true;
                    const layout = allowForma ? minimizePolaritiesByCapacity(defaultPolarities, proposal.slots, proposal.ranks,
                        capacityConfig, capacitySlots, undefined, opts.maxFormaCount, lockedMask).mainPolarities : polarities;
                    return fitsCapacity(proposal.slots, proposal.ranks, capacityConfig, layout, capacitySlots);
                });
                const proxyCache = new Map<string, number>();
                const ranked = legal.map((proposal) => {
                    const key = getBeamStateSignature(proposal.slots, proposal.ranks, true);
                    let score = proxyCache.get(key);
                    if (score === undefined) {
                        score = scoreSlots(
                    weapon, proposal.slots, proposal.ranks, "scaling", targetFaction, currentArcaneEffect,
                    base, opts.conditionalState, opts.targetProfileOverride, undefined, opts.meleeStanceCombo,
                        );
                        proxyCache.set(key, score);
                    }
                    return { proposal, score };
                }).sort((left, right) => right.score - left.score);
                const selected = new Set(ranked.slice(0, 24).map((entry) => entry.proposal));
                const families = new Set(ranked.slice(0, 24).flatMap((entry) => entry.proposal.families));
                for (const entry of ranked) {
                    if (selected.size >= 48) break;
                    const family = entry.proposal.families.find((name) => !families.has(name));
                    if (family) { families.add(family); selected.add(entry.proposal); }
                }
                for (const entry of ranked) {
                    if (selected.size >= 48) break;
                    selected.add(entry.proposal);
                }
                shortlist = [...selected];
            }
            // Different open slots can produce the same scoring order. Check
            // capacity before deduplication because their layouts can differ.
            const checked = new Set<string>();
            for (const proposal of shortlist) {
                if (allowForma && capacityConfig) {
                    const layout = minimizePolaritiesByCapacity(defaultPolarities, proposal.slots, proposal.ranks,
                        capacityConfig, capacitySlots, undefined, opts.maxFormaCount, lockedMask).mainPolarities;
                    if (!fitsCapacity(proposal.slots, proposal.ranks, capacityConfig, layout, capacitySlots)) continue;
                }
                const key = getBeamStateSignature(proposal.slots, proposal.ranks, allowForma);
                if (checked.has(key)) continue;
                checked.add(key);
                consider(proposal.slots, proposal.ranks);
            }
            const best = selection.best;
            if (!best) {
                // A proxy stall can hide a finite-objective improvement.
                if (largePool && pass < 4) { pass = 3; continue; }
                break;
            }
            slots = best.slots;
            ranks = best.ranks;
            polarities = best.polarities;
            current = best.result;
            currentArcaneEffect = best.arcaneEffect;
            refined = true;
        }
        return { slots, ranks, polarities, ...current, candidatesEvaluated, refined };
    }
    // Expected TTK has no secondary damage-rate tie-break between builds that
    // kill at the same instant. A time-zero kill is its lower bound, so no
    // replacement can improve it. The window-DPS objective always compares its
    // exact applied-damage rate over the full fixed horizon.

    const seedAssignments = new Set<string>();
    const primaryEncounterSeeds = goal === "windowDps"
        ? expectedEncounterSeeds.slice(0, EXPECTED_ENCOUNTER_SEED_LIMIT)
        : expectedEncounterSeeds;
    for (const seed of primaryEncounterSeeds) {
        const assigned = assignModsToSlots(
            seed.mods,
            seed.ranks,
            assignmentPolarities,
            slots.length,
            allowForma,
            opts.maxFormaCount,
        );
        const seedPolarities = allowForma
            ? minimizePolaritiesByCapacity(
                defaultPolarities,
                assigned.slotMods,
                assigned.slotRanks,
                capacityConfig,
                capacitySlots,
                undefined,
                opts.maxFormaCount,
                opts.lockedSlotMask ?? [],
            ).mainPolarities
            : assigned.resultPolarities;
        if (capacityConfig && !fitsCapacity(
            assigned.slotMods,
            assigned.slotRanks,
            capacityConfig,
            seedPolarities,
            capacitySlots,
        )) continue;
        const signature = getBeamStateSignature(
            assigned.slotMods.filter((mod): mod is ModEntry => !!mod),
            assigned.slotMods.flatMap((mod, index) => mod ? [assigned.slotRanks[index]] : []),
            true,
        );
        if (seedAssignments.has(signature)) continue;
        seedAssignments.add(signature);
        const evaluated = exactScore(assigned.slotMods, assigned.slotRanks);
        candidatesEvaluated++;
        if (isFiniteObjectiveBetter(goal, evaluated, current)) {
            slots = [...assigned.slotMods];
            ranks = [...assigned.slotRanks];
            polarities = seedPolarities;
            current = evaluated;
            refined = true;
        }
    }

    const refinePassLimit = passLimitOverride ?? (goal === "windowDps"
        ? ENCOUNTER_WINDOW_DPS_REFINE_PASSES + WINDOW_DPS_EXACT_NEIGHBOR_PASSES
        : goal === "timeToKill" ? ENCOUNTER_TTK_REFINE_PASSES : ENCOUNTER_REFINE_PASSES);
    let highOrderTtkSearchUsed = false;
    for (let pass = 0; pass < refinePassLimit; pass++) {
        const hasMagneticDefenseTargetPool = hasMagneticDefensePool(targetFaction, opts.targetProfileOverride);
        const candidateLimit = ENCOUNTER_REFINE_CANDIDATE_LIMIT +
            (goal === "windowDps"
                ? WINDOW_DPS_EXTRA_CANDIDATE_LIMIT
                : goal === "timeToKill" && hasMagneticDefenseTargetPool
                    ? ENCOUNTER_TTK_DEFENSE_EXTRA_CANDIDATE_LIMIT
                    : 0);
        type EncounterReplacementProposal = {
            slots: (ModEntry | null)[];
            ranks: number[];
            polarities: string[];
            arcaneEffect: Partial<ModEffect> | null;
            proxyScore: number;
            elementTheme: string;
            elementTransition: string;
            replacedModUniqueName?: string;
            candidates: Candidate[];
        };
        const refreshProposalArcaneProxy = (proposal: EncounterReplacementProposal) => {
            if (!opts.optimizeArcane || !opts.arcaneCandidates?.length) return;
            proposal.arcaneEffect = selectProposalArcaneEffect(proposal.slots, proposal.ranks);
            proposal.proxyScore = scoreSlots(
                weapon,
                proposal.slots,
                proposal.ranks,
                goal === "timeToKill" ? "scaling" : goal,
                targetFaction,
                proposal.arcaneEffect,
                [...preEquippedEffects, ...extraEffects],
                opts.conditionalState,
                opts.targetProfileOverride,
                undefined,
                opts.meleeStanceCombo,
            );
        };
        const refreshJointArcaneProxies = (
            proposalsToRefresh: EncounterReplacementProposal[],
            families: string[],
        ) => {
            if (!opts.optimizeArcane || !opts.arcaneCandidates?.length) return;
            const jointShortlist = new Set<EncounterReplacementProposal>();
            const useExactFiniteArcane = goal === "timeToKill" && opts.arcaneCandidates.length <= 2 && !preEquippedEffects.length;
            const proposalLimit = candidates.length <= 4 && opts.arcaneCandidates.length <= 2 && !preEquippedEffects.length
                ? proposalsToRefresh.length
                : useExactFiniteArcane
                    ? ARCANE_MOD_JOINT_EXACT_SHORTLIST_LIMIT
                    : preEquippedEffects.length
                        ? ARCANE_MOD_JOINT_PRE_EQUIPPED_SHORTLIST_LIMIT
                        : candidates.length <= 4
                            ? ARCANE_MOD_JOINT_SMALL_POOL_PROXY_SHORTLIST_LIMIT
                        : ARCANE_MOD_JOINT_PROXY_SHORTLIST_LIMIT;
            if (useExactFiniteArcane) {
                const tempoProposals = proposalsToRefresh.filter((proposal) =>
                    proposal.candidates.some((candidate) =>
                        expectedEncounterCandidateFamilies(candidate).includes("tempo-damage-tradeoff"),
                    ),
                );
                const topTempoCandidate = tempoProposals[0]?.candidates[0];
                if (topTempoCandidate) {
                    const tempoCandidateKey = `${topTempoCandidate.mod.uniqueName}@${topTempoCandidate.rank}`;
                    for (const proposal of tempoProposals) {
                        const candidate = proposal.candidates[0];
                        if (!candidate || `${candidate.mod.uniqueName}@${candidate.rank}` !== tempoCandidateKey) continue;
                        jointShortlist.add(proposal);
                        if (jointShortlist.size >= Math.min(ENCOUNTER_SLOT_ALTERNATIVE_LIMIT, proposalLimit)) break;
                    }
                }
            }
            for (const family of families) {
                if (jointShortlist.size >= proposalLimit) break;
                const proposal = proposalsToRefresh.find((entry) => entry.candidates.some((candidate) =>
                    expectedEncounterCandidateFamilies(candidate).includes(family),
                ));
                if (proposal) jointShortlist.add(proposal);
            }
            for (const proposal of proposalsToRefresh) {
                if (jointShortlist.size >= proposalLimit) break;
                jointShortlist.add(proposal);
            }
            for (const proposal of jointShortlist) refreshProposalArcaneProxy(proposal);
            proposalsToRefresh.sort((left, right) => right.proxyScore - left.proxyScore);
        };
        const proposals = new Map<string, EncounterReplacementProposal>();
        const existing = slots.flatMap((mod, index) => mod ? [{ mod, rank: ranks[index] ?? mod.fusionLimit, index }] : []);

        for (const candidate of candidates) {
            for (let replacedIndex = -1; replacedIndex < existing.length; replacedIndex++) {
                const replaced = replacedIndex >= 0 ? existing[replacedIndex] : null;
                const baseMods = existing.filter((entry) => entry !== replaced).map((entry) => entry.mod);
                const baseRanks = existing.filter((entry) => entry !== replaced).map((entry) => entry.rank);
                if (baseMods.some((mod) => mod.uniqueName === candidate.mod.uniqueName ||
                    mod.incompatibilityGroup === candidate.mod.incompatibilityGroup)) continue;
                if (replaced && replaced.mod.uniqueName === candidate.mod.uniqueName && replaced.rank === candidate.rank) continue;

                // A replacement occupies the removed mod's source slot. Appending
                // it would reorder primary-element contributions and can make the
                // encounter scorer evaluate a different combination than the UI's
                // slot order. New mods still append to the current ordered build.
                const trialMods = replaced
                    ? existing.map((entry) => entry === replaced ? candidate.mod : entry.mod)
                    : [...baseMods, candidate.mod];
                const trialRanks = replaced
                    ? existing.map((entry) => entry === replaced ? candidate.rank : entry.rank)
                    : [...baseRanks, candidate.rank];
                const assigned = assignModsToSlots(
                    trialMods,
                    trialRanks,
                    assignmentPolarities,
                    slots.length,
                    allowForma,
                    opts.maxFormaCount,
                );
                const trialPolarities = allowForma
                    ? minimizePolaritiesByCapacity(
                        defaultPolarities,
                        assigned.slotMods,
                        assigned.slotRanks,
                        capacityConfig,
                        capacitySlots,
                        undefined,
                        opts.maxFormaCount,
                        opts.lockedSlotMask ?? [],
                    ).mainPolarities
                    : assigned.resultPolarities;
                if (capacityConfig && !fitsCapacity(
                    assigned.slotMods,
                    assigned.slotRanks,
                    capacityConfig,
                    trialPolarities,
                    capacitySlots,
                )) continue;

                const signature = getBeamStateSignature(assigned.slotMods.filter((mod): mod is ModEntry => !!mod), assigned.slotMods.flatMap((mod, index) => mod ? [assigned.slotRanks[index]] : []), true);
                if (proposals.has(signature)) continue;
                proposals.set(signature, {
                    slots: assigned.slotMods,
                    ranks: assigned.slotRanks,
                    polarities: trialPolarities,
                    arcaneEffect: currentArcaneEffect,
                    proxyScore: scoreSlots(
                        weapon,
                        assigned.slotMods,
                        assigned.slotRanks,
                        goal === "timeToKill" ? "scaling" : goal,
                        targetFaction,
                        currentArcaneEffect,
                        [...preEquippedEffects, ...extraEffects],
                        opts.conditionalState,
                        opts.targetProfileOverride,
                        undefined,
                        opts.meleeStanceCombo,
                    ),
                    elementTheme: expectedEncounterElementTheme(weapon, assigned.slotMods, assigned.slotRanks),
                    elementTransition: expectedEncounterElementTransition(
                        candidate.mod,
                        candidate.rank,
                        replaced?.mod ?? null,
                        replaced?.rank,
                    ),
                    replacedModUniqueName: replaced?.mod.uniqueName,
                    candidates: [candidate],
                });
            }
        }

        // Removing a selected mod can improve a finite encounter even when its
        // rank-zero stats look positive to the proxy. Give legal one-mod removals
        // a separate bounded exact-scoring allowance so they cannot crowd out
        // the existing addition and replacement shortlist.
        for (const removed of existing) {
            const trialMods = existing.filter((entry) => entry !== removed).map((entry) => entry.mod);
            const trialRanks = existing.filter((entry) => entry !== removed).map((entry) => entry.rank);
            const assigned = assignModsToSlots(
                trialMods,
                trialRanks,
                assignmentPolarities,
                slots.length,
                allowForma,
                opts.maxFormaCount,
            );
            const trialPolarities = allowForma
                ? minimizePolaritiesByCapacity(
                    defaultPolarities,
                    assigned.slotMods,
                    assigned.slotRanks,
                    capacityConfig,
                    capacitySlots,
                    undefined,
                    opts.maxFormaCount,
                    opts.lockedSlotMask ?? [],
                ).mainPolarities
                : assigned.resultPolarities;
            if (capacityConfig && !fitsCapacity(
                assigned.slotMods,
                assigned.slotRanks,
                capacityConfig,
                trialPolarities,
                capacitySlots,
            )) continue;

            const signature = getBeamStateSignature(
                assigned.slotMods.filter((mod): mod is ModEntry => !!mod),
                assigned.slotMods.flatMap((mod, index) => mod ? [assigned.slotRanks[index]] : []),
                true,
            );
            if (proposals.has(signature)) continue;
            proposals.set(signature, {
                slots: assigned.slotMods,
                ranks: assigned.slotRanks,
                polarities: trialPolarities,
                arcaneEffect: currentArcaneEffect,
                proxyScore: scoreSlots(
                    weapon,
                    assigned.slotMods,
                    assigned.slotRanks,
                    goal === "timeToKill" ? "scaling" : goal,
                    targetFaction,
                    currentArcaneEffect,
                    [...preEquippedEffects, ...extraEffects],
                    opts.conditionalState,
                    opts.targetProfileOverride,
                    undefined,
                    opts.meleeStanceCombo,
                ),
                elementTheme: expectedEncounterElementTheme(weapon, assigned.slotMods, assigned.slotRanks),
                elementTransition: "",
                replacedModUniqueName: removed.mod.uniqueName,
                candidates: [],
            });
        }

        const sortedProposals = [...proposals.values()]
            .sort((left, right) => right.proxyScore - left.proxyScore);
        let shortlist = sortedProposals.slice(0, ENCOUNTER_REFINE_PROXY_SHORTLIST);
        const shortlistedSignatures = new Set(shortlist.map((proposal) => proposal.elementTheme));
        const shortlistedTransitions = new Set<string>();
        const shortlistedTransitionCandidates = new Set(shortlist.flatMap((proposal) => proposal.candidates.map((candidate) =>
            `${candidate.mod.uniqueName}@${candidate.rank}`,
        )));
        for (const proposal of sortedProposals) {
            if (shortlist.length >= ENCOUNTER_REFINE_PROXY_SHORTLIST + ENCOUNTER_REFINE_ELEMENT_TRANSITION_LIMIT) break;
            if (!proposal.elementTransition || shortlistedTransitions.has(proposal.elementTransition)) continue;
            const candidateKey = `${proposal.candidates[0]?.mod.uniqueName}@${proposal.candidates[0]?.rank}`;
            if (shortlistedTransitionCandidates.has(candidateKey)) continue;
            shortlistedTransitions.add(proposal.elementTransition);
            shortlistedTransitionCandidates.add(candidateKey);
            shortlist.push(proposal);
        }
        for (const proposal of sortedProposals) {
            if (shortlist.length >= ENCOUNTER_REFINE_PROXY_SHORTLIST +
                ENCOUNTER_REFINE_ELEMENT_TRANSITION_LIMIT + ENCOUNTER_REFINE_ELEMENT_THEME_LIMIT) break;
            if (!proposal.elementTheme || shortlistedSignatures.has(proposal.elementTheme)) continue;
            shortlistedSignatures.add(proposal.elementTheme);
            shortlist.push(proposal);
        }
        const singleCandidateKeys = new Set(shortlist.flatMap((proposal) => proposal.candidates.map((candidate) =>
            `${candidate.mod.uniqueName}@${candidate.rank}`,
        )));
        if (goal === "windowDps") {
            // Seeded full-pool audits found near-substitute misses in multishot,
            // critical, melee attack speed, and status builds. Reserve these
            // second choices before broad family coverage can consume the bounded
            // shortlist; a Corpus heavy-slam case improved on both Fury and
            // Elementalist substitutions. Shield-heavy exact windows also benefit
            // from checking more than one elemental-status candidate against a
            // critical outgoing slot, so reserve a small second-choice sample in
            // each combined element/status family before the generic shortlist fills.
            const windowCandidateFamilies: Array<[string, number]> = [
                ["multishot", 2], ["critical", 2], ["melee-attack-speed", 2], ["status", 2],
                ["elemental-cold-status", 2], ["elemental-toxin-status", 2],
                ["elemental-heat-status", 3], ["elemental-electricity-status", 2],
            ];
            if (hasMagneticDefensePool(targetFaction, opts.targetProfileOverride)) {
                // Magnetic applications improve damage against Shields and
                // Overguard. Reserve the family before generic elemental
                // candidates can fill the bounded exact-scoring shortlist.
                windowCandidateFamilies.unshift(["elemental-magnetic", 1]);
            }
            for (const [family, candidateLimitForFamily] of windowCandidateFamilies) {
                const representedCandidates = new Set(shortlist.flatMap((proposal) => proposal.candidates)
                    .filter((candidate) => expectedEncounterCandidateFamilies(candidate).includes(family))
                    .map((candidate) => `${candidate.mod.uniqueName}@${candidate.rank}`));
                for (const proposal of sortedProposals) {
                    if (representedCandidates.size >= candidateLimitForFamily || shortlist.length >= candidateLimit) break;
                    const candidate = proposal.candidates[0];
                    if (!candidate || !expectedEncounterCandidateFamilies(candidate).includes(family)) continue;
                    const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                    if (representedCandidates.has(candidateKey)) continue;
                    representedCandidates.add(candidateKey);
                    singleCandidateKeys.add(candidateKey);
                    if (!shortlist.includes(proposal)) shortlist.push(proposal);
                }
            }
        }
        const deferredTtkFamilyTransitions: EncounterReplacementProposal[] = [];
        if (goal === "timeToKill" && hasMagneticDefenseTargetPool) {
            // Corpus and Overguard holdouts expose exact TTK wins from elemental
            // and status candidates that rank below the generic scaling proxy.
            // Reserve one proposal per relevant incoming family before broad
            // family coverage fills the bounded exact-scoring shortlist.
            const defenseTtkCandidateFamilies = [
                "direct-damage-per-status", "elemental-tempo", "status-damage", "elemental-toxin-status", "elemental-electricity-status",
                "elemental-heat-status", "elemental-cold-status", "elemental-magnetic-status", "elemental",
                "elemental-magnetic", "elemental-toxin",
            ];
            const candidateMatchesDefenseTtkFamily = (candidate: Candidate, family: string) =>
                family === "elemental-tempo"
                    ? hasExpectedEncounterElementalTempo(candidate)
                    : family === "direct-damage-per-status"
                    ? hasExpectedEncounterDirectDamagePerStatus(candidate)
                    : expectedEncounterCandidateFamilies(candidate).includes(family);
            for (const family of defenseTtkCandidateFamilies) {
                if (shortlist.length >= candidateLimit) break;
                const representedCandidates = new Set(shortlist.flatMap((proposal) => proposal.candidates)
                    .filter((candidate) => candidateMatchesDefenseTtkFamily(candidate, family))
                    .map((candidate) => `${candidate.mod.uniqueName}@${candidate.rank}`));
                if (representedCandidates.size > 0) continue;
                const proposal = sortedProposals.find((entry) => {
                    const candidate = entry.candidates[0];
                    return candidate && candidateMatchesDefenseTtkFamily(candidate, family);
                });
                if (!proposal) continue;
                const candidate = proposal.candidates[0]!;
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                singleCandidateKeys.add(candidateKey);
                shortlist.push(proposal);
            }
            // Incoming family alone is not enough: the outgoing slot changes
            // which direct, faction, or elemental bonuses survive. Preserve a
            // few family-pair transitions so proxy-equivalent candidates cannot
            // crowd out the exact outgoing-slot combination.
            const defenseTtkFamilyTransitions: Array<[string, string, number]> = [
                // Status-bearing elemental upgrades can improve the finite tail
                // when they replace the same element's pure-damage mod. The
                // scaling proxy may prefer another outgoing slot, so retain one
                // exact same-element transition for each primary element.
                ["elemental-heat-status", "elemental-heat", 1],
                ["elemental-cold-status", "elemental-cold", 1],
                ["elemental-electricity-status", "elemental-electricity", 1],
                ["elemental-toxin-status", "elemental-toxin", 1],
                ["elemental-tempo", "base-damage", 1],
                ["direct-damage-per-status", "base-damage", 2],
                ["direct-damage-per-status", "elemental-magnetic", 1],
                ["status-damage", "faction-damage", 1],
                ["status-damage", "base-damage", 1],
                ["elemental", "base-damage", 1],
                ["elemental-electricity-status", "elemental-toxin-status", 1],
                ["elemental-toxin-status", "elemental-magnetic", 1],
                ["elemental-toxin-status", "elemental-magnetic-status", 1],
            ];
            let defenseTtkTransitionProposals = 0;
            const defenseTtkTransitionSignatures = new Set<string>();
            for (const [incomingFamily, outgoingFamily, familyLimit] of defenseTtkFamilyTransitions) {
                let addedForFamilyPair = 0;
                for (const proposal of sortedProposals) {
                    if (shortlist.length >= candidateLimit || addedForFamilyPair >= familyLimit) break;
                    const candidate = proposal.candidates[0];
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    if (!candidate || !outgoing ||
                        !candidateMatchesDefenseTtkFamily(candidate, incomingFamily) ||
                        !expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank }).includes(outgoingFamily)) {
                        continue;
                    }
                    const signature = `${candidate.mod.uniqueName}@${candidate.rank}|${proposal.replacedModUniqueName}`;
                    if (defenseTtkTransitionSignatures.has(signature) || shortlist.includes(proposal)) continue;
                    defenseTtkTransitionSignatures.add(signature);
                    shortlist.push(proposal);
                    singleCandidateKeys.add(`${candidate.mod.uniqueName}@${candidate.rank}`);
                    addedForFamilyPair++;
                    defenseTtkTransitionProposals++;
                }
                if (defenseTtkTransitionProposals >= ENCOUNTER_TTK_DEFENSE_TRANSITION_PROPOSAL_LIMIT) break;
            }
        }
        if (goal === "timeToKill") {
            // A matching faction-damage mod can amplify direct hits and the
            // finite status tail together. Preserve its transition over an
            // installed base-damage mod; the scaling proxy can underrank this
            // exact outgoing-slot choice even when the candidate itself is kept.
            let factionBaseTransitions = 0;
            for (const proposal of sortedProposals) {
                if (factionBaseTransitions >= ENCOUNTER_TTK_FACTION_BASE_TRANSITION_RESERVE ||
                    shortlist.length >= candidateLimit) break;
                const candidate = proposal.candidates[0];
                const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                if (!candidate || !outgoing ||
                    !expectedEncounterCandidateFamilies(candidate).includes("faction-damage") ||
                    !expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank }).includes("base-damage") ||
                    shortlist.includes(proposal)) continue;
                shortlist.push(proposal);
                factionBaseTransitions++;
            }
        }
        // Finite-encounter scoring is especially sensitive to elemental transitions;
        // reserve this family before proxy-adjacent base-damage/tempo alternatives
        // can consume the bounded single-replacement shortlist.
        const singleCandidateFamilies = [
            "tempo-damage-tradeoff", "elemental-cold-status", "elemental-toxin-status", "elemental-heat-status",
            "elemental-electricity-status", "elemental-magnetic-status", "elemental-magnetic",
            "elemental-cold", "elemental-toxin",
            "elemental-heat", "elemental-heat-direct", "elemental-electricity", "elemental",
            "multishot", "faction-damage", "critical", "reload-fire-rate", "melee-attack-speed", "fire-rate",
            "base-damage", "status-damage", "status-duration", "status", "weapon-tempo", "other",
        ];
        // Reserve one exact TTK evaluation for every distinct effect family
        // before spending the remaining shortlist on second choices from early
        // families. Proxy order alone can underrank a tempo alternative (for
        // example Vile Acceleration under a short, high-health encounter).
        for (const family of singleCandidateFamilies) {
            if (shortlist.length >= candidateLimit) break;
            for (const proposal of sortedProposals) {
                const candidate = proposal.candidates[0];
                if (!candidate || !expectedEncounterCandidateFamilies(candidate).includes(family)) continue;
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                if (singleCandidateKeys.has(candidateKey)) continue;
                singleCandidateKeys.add(candidateKey);
                if (!shortlist.includes(proposal)) shortlist.push(proposal);
                break;
            }
        }
        // The proxy-best replacement slot can miss a better finite-TTK swap when
        // another outgoing mod changes element composition or damage thresholds.
        // Keep bounded alternate replacement slots for selected candidates.
        const shortlistedReplacementSignatures = new Set(shortlist.map((proposal) => {
            const candidate = proposal.candidates[0];
            return candidate
                ? `${candidate.mod.uniqueName}@${candidate.rank}|${proposal.replacedModUniqueName ?? "<add>"}`
                : "";
        }));
        const shortlistedCandidates = new Map<string, Candidate>();
        for (const proposal of shortlist) {
            const candidate = proposal.candidates[0];
            if (!candidate) continue;
            shortlistedCandidates.set(`${candidate.mod.uniqueName}@${candidate.rank}`, candidate);
        }
        const slotAlternativeFamilies = [
            "tempo-damage-tradeoff", "status-damage", "critical", "reload-fire-rate", "melee-attack-speed", "base-damage", "status-duration",
            "elemental-heat-status", "elemental-toxin-status", "elemental-cold-status", "elemental-electricity-status",
            "elemental-heat", "elemental-toxin", "elemental-cold", "elemental-electricity",
            "elemental-magnetic-status", "elemental-magnetic", "elemental",
            "fire-rate", "weapon-tempo", "multishot", "status", "faction-damage",
        ];
        const candidatesWithSlotAlternative = new Set<string>();
        let slotAlternatives = 0;
        // Fire-rate mods that reduce per-shot damage can rank below direct-damage
        // proposals even though their faster firing wins the finite encounter.
        // Keep several outgoing-slot choices for this explicit tradeoff family;
        // a single proxy-best slot can be the wrong one for Expected TTK.
        for (const [candidateKey, candidate] of shortlistedCandidates) {
            if (shortlist.length >= candidateLimit ||
                slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT) break;
            if (!expectedEncounterCandidateFamilies(candidate).includes("tempo-damage-tradeoff")) continue;
            let alternativesForCandidate = 0;
            for (const proposal of sortedProposals) {
                if (shortlist.length >= candidateLimit ||
                    slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT) break;
                const proposalCandidate = proposal.candidates[0];
                if (!proposalCandidate || !proposal.replacedModUniqueName ||
                    `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey) continue;
                const replacementSignature = `${candidateKey}|${proposal.replacedModUniqueName}`;
                if (shortlistedReplacementSignatures.has(replacementSignature)) continue;
                shortlistedReplacementSignatures.add(replacementSignature);
                candidatesWithSlotAlternative.add(candidateKey);
                shortlist.push(proposal);
                alternativesForCandidate++;
                slotAlternatives++;
                if (shortlist.length >= candidateLimit ||
                    slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT || alternativesForCandidate >= 3) break;
            }
            if (shortlist.length >= candidateLimit ||
                slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT) break;
        }
        for (const family of slotAlternativeFamilies) {
            if (shortlist.length >= candidateLimit ||
                slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT) break;
            for (const [candidateKey, candidate] of shortlistedCandidates) {
                if (candidatesWithSlotAlternative.has(candidateKey) ||
                    !expectedEncounterCandidateFamilies(candidate).includes(family)) continue;
                const alternate = sortedProposals.find((proposal) => {
                    const proposalCandidate = proposal.candidates[0];
                    if (!proposalCandidate || !proposal.replacedModUniqueName ||
                        `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey) return false;
                    return !shortlistedReplacementSignatures.has(`${candidateKey}|${proposal.replacedModUniqueName}`);
                });
                if (!alternate) continue;
                shortlistedReplacementSignatures.add(`${candidateKey}|${alternate.replacedModUniqueName}`);
                candidatesWithSlotAlternative.add(candidateKey);
                shortlist.push(alternate);
                slotAlternatives++;
                if (shortlist.length >= candidateLimit ||
                    slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT) break;
            }
        }
        if (goal === "windowDps") {
            // A bounded proxy shortlist can include a strong candidate but spend
            // its only alternate slot on another outgoing family. Preserve a
            // couple of exact same-family substitutions (for example, one
            // multishot mod replacing another) without consuming the broader
            // cross-family slot budget.
            let sameFamilyAlternatives = 0;
            const representedSameFamilies = new Set<string>();
            for (const proposal of sortedProposals) {
                if (sameFamilyAlternatives >= WINDOW_DPS_SAME_FAMILY_SLOT_ALTERNATIVE_LIMIT) break;
                const candidate = proposal.candidates[0];
                const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                if (!candidate || !outgoing) continue;
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                if (!shortlistedCandidates.has(candidateKey)) continue;
                const signature = `${candidateKey}|${proposal.replacedModUniqueName}`;
                if (shortlistedReplacementSignatures.has(signature)) continue;
                const outgoingFamilies = new Set(expectedEncounterCandidateFamilies({
                    mod: outgoing.mod,
                    rank: outgoing.rank,
                }));
                const sharedFamilies = expectedEncounterCandidateFamilies(candidate)
                    .filter((family) => outgoingFamilies.has(family) && !representedSameFamilies.has(family));
                if (!sharedFamilies.length) continue;
                shortlistedReplacementSignatures.add(signature);
                shortlist.push(proposal);
                sharedFamilies.forEach((family) => representedSameFamilies.add(family));
                sameFamilyAlternatives++;
            }
        }
        // Second choices from broad effect families use only the remaining budget
        // after slot-specific alternatives have been reserved.
        for (const family of singleCandidateFamilies) {
            if (shortlist.length >= candidateLimit) break;
            let addedForFamily = 0;
            for (const proposal of sortedProposals) {
                if (shortlist.length >= candidateLimit) break;
                const candidate = proposal.candidates[0];
                if (!candidate || !expectedEncounterCandidateFamilies(candidate).includes(family)) continue;
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                if (singleCandidateKeys.has(candidateKey)) continue;
                singleCandidateKeys.add(candidateKey);
                if (!shortlist.includes(proposal)) shortlist.push(proposal);
                addedForFamily++;
                if (addedForFamily >= 2) break;
            }
        }
        if (shortlist.length < candidateLimit) {
            const shortlistedProposals = new Set(shortlist);
            for (const proposal of sortedProposals) {
                if (shortlist.length >= candidateLimit) break;
                if (shortlistedProposals.has(proposal)) continue;
                shortlist.push(proposal);
            }
        }
        // Keep the established 40-proposal shortlist intact, then append a bounded
        // supplement across incoming effect families. Finite-TTK value can depend on
        // which stat family leaves, including utility/status families that the proxy
        // does not rank as direct damage alternatives.
        let familySlotExtras = 0;
        const candidatesReplacingSpecialDamageEffects = new Set<string>();
        for (const proposal of sortedProposals) {
            const candidate = proposal.candidates[0];
            const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
            if (!candidate || !outgoing) continue;
            if (expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                .includes("weapon-specific-damage")) {
                candidatesReplacingSpecialDamageEffects.add(`${candidate.mod.uniqueName}@${candidate.rank}`);
            }
        }
        const rankedFactionCandidateMoves = new Map<string, { candidate: Candidate; proxyScore: number }>();
        for (const proposal of sortedProposals) {
            const candidate = proposal.candidates[0];
            if (!candidate || !expectedEncounterCandidateFamilies(candidate).includes("faction-damage")) continue;
            const key = `${candidate.mod.uniqueName}@${candidate.rank}`;
            const previous = rankedFactionCandidateMoves.get(key);
            if (!previous || proposal.proxyScore > previous.proxyScore) {
                rankedFactionCandidateMoves.set(key, { candidate, proxyScore: proposal.proxyScore });
            }
        }
        const secondaryFactionCandidate = [...rankedFactionCandidateMoves.values()]
            .sort((left, right) => right.proxyScore - left.proxyScore)[1]?.candidate;
        if (goal === "windowDps") {
            // Exact shield-heavy windows can favor elemental-status effects over
            // a critical mod even when their sustained proxy ranks that swap low.
            // Preserve one outgoing-critical slot option per primary element
            // family from the existing bounded family-slot supplement.
            for (const family of [
                "elemental-cold-status", "elemental-toxin-status",
                "elemental-heat-status", "elemental-electricity-status",
            ]) {
                if (familySlotExtras >= ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT) break;
                const proposal = sortedProposals.find((entry) => {
                    const candidate = entry.candidates[0];
                    const outgoing = existing.find((equipped) => equipped.mod.uniqueName === entry.replacedModUniqueName);
                    if (!candidate || !outgoing ||
                        !expectedEncounterCandidateFamilies(candidate).includes(family) ||
                        !expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank }).includes("critical")) {
                        return false;
                    }
                    const signature = `${candidate.mod.uniqueName}@${candidate.rank}|${entry.replacedModUniqueName}`;
                    return !shortlistedReplacementSignatures.has(signature);
                });
                if (!proposal) continue;
                const candidate = proposal.candidates[0]!;
                shortlistedReplacementSignatures.add(`${candidate.mod.uniqueName}@${candidate.rank}|${proposal.replacedModUniqueName}`);
                shortlist.push(proposal);
                familySlotExtras++;
            }
            if (hasMagneticDefensePool(targetFaction, opts.targetProfileOverride)) {
                const preferredFactionCandidateKey = secondaryFactionCandidate
                    ? `${secondaryFactionCandidate.mod.uniqueName}@${secondaryFactionCandidate.rank}`
                    : null;
                const magneticDefenseWindowSlotFamilies: Array<[string, (families: string[]) => boolean]> = [
                    ["elemental-magnetic", (families) => families.includes("elemental")],
                    ["multishot", (families) => families.includes("critical")],
                    ["status", (families) => families.some((family) =>
                        family.startsWith("elemental-") && family.endsWith("-status"),
                    )],
                    ["faction-damage", (families) => families.includes("multishot")],
                ];
                for (const [incomingFamily, outgoingFamilyMatches] of magneticDefenseWindowSlotFamilies) {
                    if (familySlotExtras >= ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT) break;
                    const proposal = sortedProposals.find((entry) => {
                        const candidate = entry.candidates[0];
                        const outgoing = existing.find((equipped) => equipped.mod.uniqueName === entry.replacedModUniqueName);
                        const candidateKey = candidate ? `${candidate.mod.uniqueName}@${candidate.rank}` : "";
                        const matchesIncomingFamily = incomingFamily === "faction-damage" && preferredFactionCandidateKey
                            ? candidateKey === preferredFactionCandidateKey
                            : !!candidate && expectedEncounterCandidateFamilies(candidate).includes(incomingFamily);
                        if (!candidate || !outgoing ||
                            !matchesIncomingFamily ||
                            !outgoingFamilyMatches(expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank }))) {
                            return false;
                        }
                        const signature = `${candidate.mod.uniqueName}@${candidate.rank}|${entry.replacedModUniqueName}`;
                        return !shortlistedReplacementSignatures.has(signature);
                    });
                    if (!proposal) continue;
                    const candidate = proposal.candidates[0]!;
                    shortlistedReplacementSignatures.add(`${candidate.mod.uniqueName}@${candidate.rank}|${proposal.replacedModUniqueName}`);
                    shortlist.push(proposal);
                    familySlotExtras++;
                }
            }
        }
        if (goal === "timeToKill") {
            // A tempo mod can improve finite TTK by replacing a status-tail slot
            // even when the sustained proxy favors a direct-damage outgoing mod.
            // Include reload-triggered fire rate, magazine/reload efficiency, and
            // direct fire/attack speed alongside explicit damage-for-tempo mods.
            // Keep exact status-tail comparisons for shortlisted tempo candidates
            // before the remaining family-slot budget is spent.
            const finiteTtkTempoFamilies = new Set([
                "tempo-damage-tradeoff", "reload-fire-rate", "fire-rate",
                "melee-attack-speed", "weapon-tempo",
            ]);
            const tempoCandidateMoves = [...shortlistedCandidates.entries()]
                .filter(([, candidate]) => expectedEncounterCandidateFamilies(candidate)
                    .some((family) => finiteTtkTempoFamilies.has(family)))
                .map(([candidateKey, candidate]) => ({
                    candidateKey,
                    candidate,
                    proxyScore: sortedProposals.find((proposal) => {
                        const proposalCandidate = proposal.candidates[0];
                        return proposalCandidate &&
                            `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` === candidateKey;
                    })?.proxyScore ?? Number.NEGATIVE_INFINITY,
                }))
                .sort((left, right) => right.proxyScore - left.proxyScore);
            for (const { candidateKey } of tempoCandidateMoves) {
                for (const outgoingFamily of ["status-duration", "status-damage"]) {
                    if (familySlotExtras >= ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT) break;
                    const proposal = sortedProposals.find((entry) => {
                        const candidate = entry.candidates[0];
                        const outgoing = existing.find((equipped) => equipped.mod.uniqueName === entry.replacedModUniqueName);
                        if (!candidate || !outgoing ||
                            `${candidate.mod.uniqueName}@${candidate.rank}` !== candidateKey ||
                            shortlistedReplacementSignatures.has(`${candidateKey}|${entry.replacedModUniqueName}`)) return false;
                        return expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                            .includes(outgoingFamily);
                    });
                    if (!proposal) continue;
                    shortlistedReplacementSignatures.add(`${candidateKey}|${proposal.replacedModUniqueName}`);
                    shortlist.push(proposal);
                    familySlotExtras++;
                }
            }
        }
        // Full-tail window scoring makes status damage / duration swaps valuable
        // even when their sustained-proxy score is modest. Prioritize those exact
        // candidates so the bounded outgoing-slot family budget retains the move.
        const familySlotCandidateKeys = [...shortlistedCandidates.keys()].sort((left, right) => {
            const leftCandidate = shortlistedCandidates.get(left)!;
            const rightCandidate = shortlistedCandidates.get(right)!;
            const hasWindowStatusTailSlot = (candidateKey: string, candidate: Candidate) =>
                goal === "windowDps" &&
                expectedEncounterCandidateFamilies(candidate).includes("status-damage") &&
                sortedProposals.some((proposal) => {
                    const proposalCandidate = proposal.candidates[0];
                    if (!proposalCandidate || !proposal.replacedModUniqueName ||
                        `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey ||
                        shortlistedReplacementSignatures.has(`${candidateKey}|${proposal.replacedModUniqueName}`)) return false;
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return !!outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("status-duration");
                });
            const leftWindowStatusTailSlot = hasWindowStatusTailSlot(left, leftCandidate);
            const rightWindowStatusTailSlot = hasWindowStatusTailSlot(right, rightCandidate);
            if (leftWindowStatusTailSlot !== rightWindowStatusTailSlot) {
                return Number(rightWindowStatusTailSlot) - Number(leftWindowStatusTailSlot);
            }
            const leftWindowStatusDuration = goal === "windowDps" &&
                expectedEncounterCandidateFamilies(leftCandidate).includes("status-duration");
            const rightWindowStatusDuration = goal === "windowDps" &&
                expectedEncounterCandidateFamilies(rightCandidate).includes("status-duration");
            if (leftWindowStatusDuration !== rightWindowStatusDuration) {
                return Number(rightWindowStatusDuration) - Number(leftWindowStatusDuration);
            }
            const hasWindowElementalCriticalSlot = (candidateKey: string, candidate: Candidate) =>
                goal === "windowDps" &&
                expectedEncounterCandidateFamilies(candidate).includes("elemental") &&
                sortedProposals.some((proposal) => {
                    const proposalCandidate = proposal.candidates[0];
                    if (!proposalCandidate || !proposal.replacedModUniqueName ||
                        `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey ||
                        shortlistedReplacementSignatures.has(`${candidateKey}|${proposal.replacedModUniqueName}`)) return false;
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return !!outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("critical");
                });
            const leftWindowElementalCriticalSlot = hasWindowElementalCriticalSlot(left, leftCandidate);
            const rightWindowElementalCriticalSlot = hasWindowElementalCriticalSlot(right, rightCandidate);
            if (leftWindowElementalCriticalSlot !== rightWindowElementalCriticalSlot) {
                return Number(rightWindowElementalCriticalSlot) - Number(leftWindowElementalCriticalSlot);
            }
            const hasWindowWeaponTempoSlot = (candidateKey: string, candidate: Candidate) => {
                if (goal !== "windowDps") return false;
                const candidateFamilies = expectedEncounterCandidateFamilies(candidate);
                if (!candidateFamilies.some((family) => [
                    "elemental", "critical", "base-damage", "multishot", "status-damage", "faction-damage",
                ].includes(family))) return false;
                return sortedProposals.some((proposal) => {
                    const proposalCandidate = proposal.candidates[0];
                    if (!proposalCandidate || !proposal.replacedModUniqueName ||
                        `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey ||
                        shortlistedReplacementSignatures.has(`${candidateKey}|${proposal.replacedModUniqueName}`)) return false;
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return !!outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("weapon-tempo");
                });
            };
            const leftWindowWeaponTempoSlot = hasWindowWeaponTempoSlot(left, leftCandidate);
            const rightWindowWeaponTempoSlot = hasWindowWeaponTempoSlot(right, rightCandidate);
            if (leftWindowWeaponTempoSlot !== rightWindowWeaponTempoSlot) {
                return Number(rightWindowWeaponTempoSlot) - Number(leftWindowWeaponTempoSlot);
            }
            const leftSpecial = candidatesReplacingSpecialDamageEffects.has(left);
            const rightSpecial = candidatesReplacingSpecialDamageEffects.has(right);
            const leftPriority = Number(leftSpecial) * 2 + Number(leftSpecial &&
                expectedEncounterCandidateFamilies(leftCandidate).includes("elemental-heat-direct"));
            const rightPriority = Number(rightSpecial) * 2 + Number(rightSpecial &&
                expectedEncounterCandidateFamilies(rightCandidate).includes("elemental-heat-direct"));
            return rightPriority - leftPriority;
        });
        for (const candidateKey of familySlotCandidateKeys) {
            const slotCandidate = shortlistedCandidates.get(candidateKey);
            if (!slotCandidate) continue;
            const representedOutgoingFamilies = new Set<string>();
            for (const proposal of shortlist) {
                const proposalCandidate = proposal.candidates[0];
                if (!proposalCandidate ||
                    `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey ||
                    !proposal.replacedModUniqueName) continue;
                const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                if (!outgoing) continue;
                for (const family of expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })) {
                    representedOutgoingFamilies.add(family);
                }
            }
            const candidateProposals = sortedProposals.filter((proposal) =>
                proposal.candidates[0] &&
                `${proposal.candidates[0].mod.uniqueName}@${proposal.candidates[0].rank}` === candidateKey,
            );
            const specialEffectProposals = candidateProposals.filter((proposal) => {
                const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                return outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                    .includes("weapon-specific-damage");
            });
            const statusTailProposals = goal === "windowDps" &&
                expectedEncounterCandidateFamilies(slotCandidate).includes("status-damage")
                ? candidateProposals.filter((proposal) => {
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("status-duration");
                })
                : [];
            const windowTempoProposals = goal === "windowDps" &&
                expectedEncounterCandidateFamilies(slotCandidate).some((family) => [
                    "elemental", "critical", "base-damage", "multishot", "status-damage", "faction-damage",
                ].includes(family))
                ? candidateProposals.filter((proposal) => {
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("weapon-tempo");
                })
                : [];
            const elementalCriticalProposals = goal === "windowDps" &&
                expectedEncounterCandidateFamilies(slotCandidate).includes("elemental")
                ? candidateProposals.filter((proposal) => {
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("critical");
                })
                : [];
            const prioritizedCandidateProposals = [
                ...specialEffectProposals,
                ...statusTailProposals.filter((proposal) => !specialEffectProposals.includes(proposal)),
                ...elementalCriticalProposals.filter((proposal) =>
                    !specialEffectProposals.includes(proposal) && !statusTailProposals.includes(proposal),
                ),
                ...windowTempoProposals.filter((proposal) =>
                    !specialEffectProposals.includes(proposal) && !statusTailProposals.includes(proposal) &&
                    !elementalCriticalProposals.includes(proposal),
                ),
                ...candidateProposals.filter((proposal) =>
                    !specialEffectProposals.includes(proposal) && !statusTailProposals.includes(proposal) &&
                    !elementalCriticalProposals.includes(proposal) && !windowTempoProposals.includes(proposal),
                ),
            ];
            for (const proposal of prioritizedCandidateProposals) {
                if (familySlotExtras >= ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT) break;
                const proposalCandidate = proposal.candidates[0];
                if (!proposalCandidate || !proposal.replacedModUniqueName ||
                    `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey) continue;
                const replacementSignature = `${candidateKey}|${proposal.replacedModUniqueName}`;
                if (shortlistedReplacementSignatures.has(replacementSignature)) continue;
                const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                if (!outgoing) continue;
                const newOutgoingFamilies = expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                    .filter((family) => !representedOutgoingFamilies.has(family));
                if (!newOutgoingFamilies.length) continue;
                shortlistedReplacementSignatures.add(replacementSignature);
                shortlist.push(proposal);
                for (const family of newOutgoingFamilies) representedOutgoingFamilies.add(family);
                familySlotExtras++;
            }
            if (familySlotExtras >= ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT) break;
        }
        let removalProposalsAdded = 0;
        for (const proposal of sortedProposals) {
            if (removalProposalsAdded >= ENCOUNTER_REFINE_REMOVAL_LIMIT || proposal.candidates.length ||
                !proposal.replacedModUniqueName) continue;
            if (!shortlist.includes(proposal)) {
                // Removal alternatives have a separate small budget. Evicting a
                // replacement here can discard a family/slot alternative that
                // the existing exact-TTK regressions rely on.
                if (shortlist.length >= candidateLimit + ENCOUNTER_REFINE_REMOVAL_LIMIT) break;
                shortlist.push(proposal);
            }
            removalProposalsAdded++;
        }
        if (goal === "windowDps" && pass >= ENCOUNTER_WINDOW_DPS_REFINE_PASSES) {
            // Proxy-led search is fast, but can rank the best outgoing slot too
            // low for a strong incoming mod. Finish with exact legal one-mod
            // neighborhoods; repeat after an improving move until the local
            // neighborhood stalls or the explicit latency cap is reached.
            shortlist = sortedProposals;
        }
        if (goal === "timeToKill" && hasMagneticDefenseTargetPool) {
            // Mixed defenses can reward a different ordered pair of pure
            // elements or a critical/status mod replacing an elemental-status
            // mod. Keep the proxy-best legal proposal for each transition.
            const pureElementFamilies = new Set([
                "elemental-heat", "elemental-cold", "elemental-electricity", "elemental-toxin",
            ]);
            const addTransitionFamilyProposals = (
                transitionFor: (incoming: string[], outgoing: string[]) => string | null,
                proposalLimit: number,
                alternativesPerTransition = 1,
            ) => {
                const transitionCounts = new Map<string, number>();
                let added = 0;
                for (const proposal of sortedProposals) {
                    if (added >= proposalLimit) break;
                    const candidate = proposal.candidates[0];
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    if (!candidate || !outgoing) continue;
                    const incomingFamilies = expectedEncounterCandidateFamilies(candidate);
                    const outgoingFamilies = expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank });
                    const transition = transitionFor(incomingFamilies, outgoingFamilies);
                    if (!transition || (transitionCounts.get(transition) ?? 0) >= alternativesPerTransition) continue;
                    transitionCounts.set(transition, (transitionCounts.get(transition) ?? 0) + 1);
                    if (shortlist.includes(proposal) || deferredTtkFamilyTransitions.includes(proposal)) continue;
                    deferredTtkFamilyTransitions.push(proposal);
                    added++;
                }
            };
            addTransitionFamilyProposals((incoming, outgoing) => {
                const incomingElement = incoming.find((family) => pureElementFamilies.has(family));
                const outgoingElement = outgoing.find((family) => pureElementFamilies.has(family));
                return incomingElement && outgoingElement && incomingElement !== outgoingElement
                    ? `${incomingElement}=>${outgoingElement}`
                    : null;
            }, ENCOUNTER_TTK_PURE_ELEMENT_TRANSITION_LIMIT);
            addTransitionFamilyProposals((incoming, outgoing) => {
                const statusElement = outgoing.find((family) => /^elemental-(?:heat|cold|electricity|toxin)-status$/.test(family));
                return incoming.includes("critical") && statusElement ? `critical=>${statusElement}` : null;
            }, ENCOUNTER_TTK_CRITICAL_STATUS_TRANSITION_LIMIT, ENCOUNTER_TTK_CRITICAL_STATUS_ALTERNATIVES_PER_TRANSITION);
        }
        if (!shortlist.length) break;
        refreshJointArcaneProxies(shortlist, singleCandidateFamilies);

        let best = current;
        let bestProposal: typeof shortlist[number] | null = null;
        let bestProposalArcaneEffect = currentArcaneEffect;
        let rankedCandidateMovesForHighOrder: Array<{ candidate: Candidate; proxyScore: number }> | null = null;
        const passArcaneEffect = currentArcaneEffect;
        let jointArcaneImprovementFound = false;
        const scoreProposal = (proposal: EncounterReplacementProposal) => {
            const jointScore = exactScore(proposal.slots, proposal.ranks, proposal.arcaneEffect);
            if (!opts.optimizeArcane || !opts.arcaneCandidates?.length ||
                JSON.stringify(proposal.arcaneEffect ?? null) === JSON.stringify(passArcaneEffect ?? null)) {
                return { score: jointScore, arcaneEffect: proposal.arcaneEffect };
            }
            const currentArcaneScore = exactScore(proposal.slots, proposal.ranks, passArcaneEffect);
            if (isFiniteObjectiveBetter(goal, jointScore, currentArcaneScore)) {
                jointArcaneImprovementFound = true;
            }
            return isFiniteObjectiveBetter(goal, currentArcaneScore, jointScore)
                ? { score: currentArcaneScore, arcaneEffect: passArcaneEffect }
                : { score: jointScore, arcaneEffect: proposal.arcaneEffect };
        };
        for (const proposal of shortlist) {
            const evaluation = scoreProposal(proposal);
            candidatesEvaluated++;
            if (isFiniteObjectiveBetter(goal, evaluation.score, best)) {
                best = evaluation.score;
                bestProposal = proposal;
                bestProposalArcaneEffect = evaluation.arcaneEffect;
            }
        }
        if (!bestProposal && deferredTtkFamilyTransitions.length) {
            for (const proposal of deferredTtkFamilyTransitions) {
                const evaluation = scoreProposal(proposal);
                candidatesEvaluated++;
                if (isFiniteObjectiveBetter(goal, evaluation.score, best)) {
                    best = evaluation.score;
                    bestProposal = proposal;
                    bestProposalArcaneEffect = evaluation.arcaneEffect;
                }
            }
        }
        // A useful TTK build can require a pair of mutually reinforcing swaps:
        // neither move may win alone, so search pairs after the single-mod
        // neighborhood stalls.
        // A joint Arcane can unlock a one-mod move that otherwise appears to stall;
        // keep the bounded pair neighborhood available when that exact score improves.
        if (!bestProposal || (
            opts.optimizeArcane && opts.arcaneCandidates?.length && candidates.length > 4 && jointArcaneImprovementFound
        )) {
            const candidateMoves = new Map<string, { candidate: Candidate; proxyScore: number }>();
            for (const proposal of sortedProposals) {
                const candidate = proposal.candidates[0];
                if (!candidate) continue;
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                const currentContainsCandidate = existing.some((entry) =>
                    entry.mod.uniqueName === candidate.mod.uniqueName && entry.rank === candidate.rank,
                );
                if (currentContainsCandidate) continue;
                const prior = candidateMoves.get(candidateKey);
                if (!prior || proposal.proxyScore > prior.proxyScore) {
                    candidateMoves.set(candidateKey, { candidate, proxyScore: proposal.proxyScore });
                }
            }
            // A candidate can be illegal as a one-mod replacement because its
            // higher drain exceeds the Forma/capacity limit, yet become legal
            // when the paired replacement removes another expensive mod. Keep
            // such candidates eligible for the bounded pair pool by ranking a
            // capacity-relaxed single-slot proxy; the actual pair placement
            // below still enforces compatibility and exact capacity.
            for (const candidate of candidates) {
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                if (candidateMoves.has(candidateKey) || existing.some((entry) =>
                    entry.mod.uniqueName === candidate.mod.uniqueName && entry.rank === candidate.rank,
                )) continue;
                let bestProxyScore = Number.NEGATIVE_INFINITY;
                for (const outgoing of existing) {
                    if (lockedSlots[outgoing.index]) continue;
                    const trialSlots = [...slots];
                    const trialRanks = [...ranks];
                    trialSlots[outgoing.index] = candidate.mod;
                    trialRanks[outgoing.index] = candidate.rank;
                    const selectedMods = trialSlots.filter((mod): mod is ModEntry => !!mod);
                    const uniqueNames = selectedMods.map((mod) => mod.uniqueName);
                    const incompatibilityGroups = selectedMods
                        .map((mod) => mod.incompatibilityGroup)
                        .filter(Boolean);
                    if (new Set(uniqueNames).size !== uniqueNames.length ||
                        new Set(incompatibilityGroups).size !== incompatibilityGroups.length) continue;
                    bestProxyScore = Math.max(bestProxyScore, scoreSlots(
                        weapon,
                        trialSlots,
                        trialRanks,
                        goal === "timeToKill" ? "scaling" : goal,
                        targetFaction,
                        currentArcaneEffect,
                        [...preEquippedEffects, ...extraEffects],
                        opts.conditionalState,
                        opts.targetProfileOverride,
                        undefined,
                        opts.meleeStanceCombo,
                    ));
                }
                if (Number.isFinite(bestProxyScore)) {
                    candidateMoves.set(candidateKey, { candidate, proxyScore: bestProxyScore });
                }
            }
            const rankedCandidateMoves = [...candidateMoves.values()]
                .sort((left, right) => right.proxyScore - left.proxyScore);
            rankedCandidateMovesForHighOrder = rankedCandidateMoves;
            const pairCandidatePool: Candidate[] = [];
            const pairCandidateKeys = new Set<string>();
            const hasMagneticDefenseTargetPool = hasMagneticDefensePool(targetFaction, opts.targetProfileOverride);
            const preserveFactionElementalPair = goal === "windowDps" && hasMagneticDefenseTargetPool;
            const pairCandidatePoolLimit = preserveFactionElementalPair
                ? ENCOUNTER_WINDOW_DPS_PAIR_CANDIDATE_POOL_LIMIT
                : ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT;
            const pairRefineCandidateLimit = preserveFactionElementalPair
                ? ENCOUNTER_WINDOW_DPS_PAIR_REFINE_CANDIDATE_LIMIT
                : ENCOUNTER_PAIR_REFINE_CANDIDATE_LIMIT;
            const addPairCandidate = (entry: { candidate: Candidate }) => {
                const key = `${entry.candidate.mod.uniqueName}@${entry.candidate.rank}`;
                if (pairCandidateKeys.has(key) || pairCandidatePool.length >= pairCandidatePoolLimit) return;
                pairCandidateKeys.add(key);
                pairCandidatePool.push(entry.candidate);
            };
            const familyOrder = [
                ...(preserveFactionElementalPair ? ["elemental-magnetic"] : []),
                "status-damage", "status-duration", "critical", "base-damage", "faction-damage",
                "multishot", "reload-fire-rate", "fire-rate", "melee-attack-speed", "weapon-tempo",
                "tempo-damage-tradeoff", "elemental-cold-status", "elemental-toxin-status",
                "elemental-heat-status", "elemental-electricity-status", "elemental-cold", "elemental-toxin",
                "elemental-heat", "elemental-electricity", "elemental", "status", "other",
            ];
            const addTopCandidatesForFamily = (family: string, limit: number) => {
                let addedForFamily = 0;
                for (const entry of rankedCandidateMoves) {
                    if (addedForFamily >= limit || pairCandidatePool.length >= pairCandidatePoolLimit) break;
                    if (!expectedEncounterCandidateFamilies(entry.candidate).includes(family)) continue;
                    const key = `${entry.candidate.mod.uniqueName}@${entry.candidate.rank}`;
                    if (pairCandidateKeys.has(key)) continue;
                    const previousPoolLength = pairCandidatePool.length;
                    addPairCandidate(entry);
                    if (pairCandidatePool.length > previousPoolLength) addedForFamily++;
                }
            };
            // A two-out/two-in improvement may need two different stat families.
            // Taking two candidates from each early elemental family filled the
            // small pool before status duration, status damage, and critical
            // candidates could participate. Round-robin one per family first,
            // then use remaining slots for second choices. The pool-target
            // window path keeps one extra candidate for complementary
            // multishot interactions.
            const firstRoundLimit = preserveFactionElementalPair
                ? ENCOUNTER_WINDOW_DPS_PAIR_FIRST_ROUND_LIMIT
                : pairCandidatePoolLimit;
            for (const family of familyOrder) {
                if (pairCandidatePool.length >= firstRoundLimit) break;
                addTopCandidatesForFamily(family, 1);
            }
            if (preserveFactionElementalPair) {
                // Reserve a second multishot candidate for pool-target pair
                // swaps; the best proxy candidate can lose once paired with
                // critical chance and a base-damage slot is removed.
                addTopCandidatesForFamily("multishot", 1);
                // Keep a candidate for any primary-element Status Chance
                // family missing from the first pass. A bounded exact pair
                // check can then combine it with multishot when two installed
                // elemental mods underperform on a Shield/Overguard pool.
                for (const family of [
                    "elemental-heat-status", "elemental-cold-status",
                    "elemental-electricity-status", "elemental-toxin-status",
                ]) {
                    if (pairCandidatePool.some((candidate) =>
                        expectedEncounterCandidateFamilies(candidate).includes(family))) continue;
                    addTopCandidatesForFamily(family, 1);
                }
                // Some complementary pairs use a candidate that combines
                // critical chance and fire rate plus a separate fire-rate mod.
                // Keep both candidates eligible even if the one-per-family
                // first round filled before reaching their second choices.
                const criticalFireRateCandidate = rankedCandidateMoves.find((entry) => {
                    const families = expectedEncounterCandidateFamilies(entry.candidate);
                    return families.includes("critical") && families.includes("fire-rate");
                });
                const separateFireRateCandidate = rankedCandidateMoves.find((entry) => {
                    const families = expectedEncounterCandidateFamilies(entry.candidate);
                    return families.includes("fire-rate") && !families.includes("critical");
                });
                if (criticalFireRateCandidate) addPairCandidate(criticalFireRateCandidate);
                if (separateFireRateCandidate) addPairCandidate(separateFireRateCandidate);
            }
            const rankedSecondChoiceFamilies = familyOrder
                .map((family, index) => {
                    const nextCandidate = rankedCandidateMoves.find((entry) => {
                        const key = `${entry.candidate.mod.uniqueName}@${entry.candidate.rank}`;
                        return !pairCandidateKeys.has(key) &&
                            expectedEncounterCandidateFamilies(entry.candidate).includes(family);
                    });
                    return { family, index, proxyScore: nextCandidate?.proxyScore ?? Number.NEGATIVE_INFINITY };
                })
                .sort((left, right) => right.proxyScore - left.proxyScore || left.index - right.index)
                .map((entry) => entry.family);
            const secondChoiceFamilyOrder = preserveFactionElementalPair
                ? [
                    "faction-damage",
                    "base-damage",
                    ...rankedSecondChoiceFamilies.filter((family) =>
                        family !== "faction-damage" && family !== "base-damage",
                    ),
                ]
                : rankedSecondChoiceFamilies;
            for (const family of secondChoiceFamilyOrder) {
                addTopCandidatesForFamily(family, Math.max(0, ENCOUNTER_PAIR_CANDIDATES_PER_FAMILY - 1));
            }
            for (const entry of rankedCandidateMoves) {
                if (pairCandidatePool.length >= pairCandidatePoolLimit) break;
                addPairCandidate(entry);
            }
            if (pairCandidatePool.length >= 2) {
                const mutableSlots = slots.flatMap((mod, index) => lockedSlots[index]
                    ? []
                    : [{ index, mod, rank: ranks[index] ?? (mod?.fusionLimit ?? 0) }],
                );
                const pairProposals = new Map<string, EncounterReplacementProposal>();
                const pairTrialSignatures = new Set<string>();
                for (let leftSlot = 0; leftSlot < mutableSlots.length; leftSlot++) {
                    for (let rightSlot = leftSlot + 1; rightSlot < mutableSlots.length; rightSlot++) {
                        for (let leftCandidate = 0; leftCandidate < pairCandidatePool.length; leftCandidate++) {
                            for (let rightCandidate = leftCandidate + 1; rightCandidate < pairCandidatePool.length; rightCandidate++) {
                                const incoming = [pairCandidatePool[leftCandidate], pairCandidatePool[rightCandidate]];
                                const trialSlots = [...slots];
                                const trialRanks = [...ranks];
                                trialSlots[mutableSlots[leftSlot].index] = incoming[0].mod;
                                trialRanks[mutableSlots[leftSlot].index] = incoming[0].rank;
                                trialSlots[mutableSlots[rightSlot].index] = incoming[1].mod;
                                trialRanks[mutableSlots[rightSlot].index] = incoming[1].rank;
                                const selectedMods = trialSlots.filter((mod): mod is ModEntry => !!mod);
                                const uniqueNames = selectedMods.map((mod) => mod.uniqueName);
                                const incompatibilityGroups = selectedMods
                                    .map((mod) => mod.incompatibilityGroup)
                                    .filter(Boolean);
                                if (new Set(uniqueNames).size !== uniqueNames.length ||
                                    new Set(incompatibilityGroups).size !== incompatibilityGroups.length) continue;
                                const trialSignature = getBeamStateSignature(trialSlots, trialRanks, true);
                                if (pairTrialSignatures.has(trialSignature)) continue;
                                pairTrialSignatures.add(trialSignature);

                                const selectedRanks = trialSlots.flatMap((mod, index) => mod
                                    ? [trialRanks[index] ?? mod.fusionLimit]
                                    : [],
                                );
                                const assigned = assignModsToSlots(
                                    selectedMods,
                                    selectedRanks,
                                    assignmentPolarities,
                                    slots.length,
                                    allowForma,
                                    opts.maxFormaCount,
                                );
                                const trialPolarities = allowForma
                                    ? minimizePolaritiesByCapacity(
                                        defaultPolarities,
                                        assigned.slotMods,
                                        assigned.slotRanks,
                                        capacityConfig,
                                        capacitySlots,
                                        undefined,
                                        opts.maxFormaCount,
                                        opts.lockedSlotMask ?? [],
                                    ).mainPolarities
                                    : assigned.resultPolarities;
                                if (capacityConfig && !fitsCapacity(
                                    assigned.slotMods,
                                    assigned.slotRanks,
                                    capacityConfig,
                                    trialPolarities,
                                    capacitySlots,
                                )) continue;

                                const signature = getBeamStateSignature(
                                    assigned.slotMods,
                                    assigned.slotRanks,
                                    true,
                                );
                                if (pairProposals.has(signature)) continue;
                                pairProposals.set(signature, {
                                    slots: assigned.slotMods,
                                    ranks: assigned.slotRanks,
                                    polarities: trialPolarities,
                                    arcaneEffect: currentArcaneEffect,
                                    proxyScore: scoreSlots(
                                        weapon,
                                        assigned.slotMods,
                                        assigned.slotRanks,
                                        goal === "timeToKill" ? "scaling" : goal,
                                        targetFaction,
                                        currentArcaneEffect,
                                        [...preEquippedEffects, ...extraEffects],
                                        opts.conditionalState,
                                        opts.targetProfileOverride,
                                        undefined,
                                        opts.meleeStanceCombo,
                                    ),
                                    elementTheme: expectedEncounterElementTheme(weapon, assigned.slotMods, assigned.slotRanks),
                                    elementTransition: "",
                                    candidates: incoming,
                                });
                            }
                        }
                    }
                }

                const sortedPairProposals = [...pairProposals.values()]
                    .sort((left, right) => right.proxyScore - left.proxyScore);
                const incomingPairSignature = (proposal: EncounterReplacementProposal) => proposal.candidates
                    .map((candidate) => `${candidate.mod.uniqueName}@${candidate.rank}`)
                    .sort()
                    .join("::");
                const pairFamilySignature = (proposal: EncounterReplacementProposal) => {
                    const incomingFamilies = proposal.candidates
                        .map((candidate) => expectedEncounterCandidateFamilies(candidate).sort().join("+"))
                        .sort()
                        .join("::");
                    const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                    const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                        ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit }).sort().join("+")]
                        : [],
                    ).sort().join("::");
                    return `${incomingFamilies}=>${outgoingFamilies}`;
                };
                const proposalGroups = new Map<string, EncounterReplacementProposal[]>();
                for (const proposal of sortedPairProposals) {
                    const key = incomingPairSignature(proposal);
                    const group = proposalGroups.get(key) ?? [];
                    group.push(proposal);
                    proposalGroups.set(key, group);
                }
                const pairShortlist = sortedPairProposals.slice(0, ENCOUNTER_REFINE_PROXY_SHORTLIST);
                // Preserve an outgoing-slot alternative for the strongest incoming
                // pairs. One incoming pair can have very different finite damage after
                // replacing different installed mods. Keeping only its proxy-best slot
                // pairing misses coordinated element/tempo swaps around nonlinear
                // status thresholds.
                for (const group of [...proposalGroups.values()].slice(0, ENCOUNTER_PAIR_INCOMING_VARIANT_GROUP_LIMIT)) {
                    if (pairShortlist.length >= ENCOUNTER_PAIR_BASE_REFINE_CANDIDATE_LIMIT) break;
                    const primary = group.find((proposal) => pairShortlist.includes(proposal)) ?? group[0];
                    if (!primary) continue;
                    if (!pairShortlist.includes(primary)) pairShortlist.push(primary);
                    const primaryFamily = pairFamilySignature(primary);
                    const alternative = group.find((proposal) => proposal.elementTheme !== primary.elementTheme) ??
                        group.find((proposal) => pairFamilySignature(proposal) !== primaryFamily);
                    if (alternative && !pairShortlist.includes(alternative) &&
                        pairShortlist.length < ENCOUNTER_PAIR_BASE_REFINE_CANDIDATE_LIMIT) {
                        pairShortlist.push(alternative);
                    }
                }
                if (goal === "timeToKill") {
                    // Preserve a coordinated elemental-status plus fire-rate
                    // tradeoff even when other incoming pairs have a stronger
                    // sustained proxy. Its exact value can depend on the target's
                    // status tail and per-shot damage after both outgoing slots are
                    // chosen, so family diversity alone may collapse it into a
                    // proxy-equivalent pair.
                    const elementalStatusTempoPair = sortedPairProposals.find((proposal) => {
                        const families = proposal.candidates.map(expectedEncounterCandidateFamilies);
                        const hasElementalStatus = families.some((candidateFamilies) => candidateFamilies.some((family) =>
                            family.startsWith("elemental-") && family.endsWith("-status"),
                        ));
                        const hasTempoTradeoff = families.some((candidateFamilies) =>
                            candidateFamilies.includes("tempo-damage-tradeoff"),
                        );
                        return hasElementalStatus && hasTempoTradeoff;
                    });
                    if (elementalStatusTempoPair && !pairShortlist.includes(elementalStatusTempoPair) &&
                        pairShortlist.length < pairRefineCandidateLimit + ENCOUNTER_PAIR_ELEMENTAL_STATUS_TEMPO_RESERVE) {
                        pairShortlist.push(elementalStatusTempoPair);
                    }

                    if (hasMagneticDefenseTargetPool) {
                        // Mixed-defense TTK can reward a critical-damage upgrade
                        // paired with a status-capable element while replacing
                        // two installed elemental mods. Preserve a bounded set
                        // of distinct outgoing element/status mixes because the
                        // scaling proxy can underrank the exact finite result.
                        const elementalStatusCriticalPairs = new Set<string>();
                        let elementalStatusCriticalPairsAdded = 0;
                        for (const proposal of sortedPairProposals) {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (!proposal.candidates.some(hasExpectedEncounterCriticalDamage)) continue;
                            const incomingElementalStatusFamilies = incomingFamilies.flatMap((families) =>
                                families.filter((family) => /^elemental-(?:heat|cold|electricity|toxin)-status$/.test(family)),
                            );
                            if (incomingElementalStatusFamilies.length === 0) continue;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })]
                                : [],
                            );
                            const outgoingElementalCount = outgoingFamilies.filter((families) =>
                                families.some((family) => family === "elemental" || family.startsWith("elemental-")),
                            ).length;
                            const outgoingElementalStatusFamilies = outgoingFamilies.flatMap((families) =>
                                families.filter((family) => /^elemental-(?:heat|cold|electricity|toxin)-status$/.test(family)),
                            );
                            if (outgoingElementalCount < 2 || outgoingElementalStatusFamilies.length === 0) continue;
                            const signature = [
                                incomingPairSignature(proposal),
                                [...incomingElementalStatusFamilies].sort().join("+"),
                                [...outgoingElementalStatusFamilies].sort().join("+"),
                                outgoingFamilies.flatMap((families) => families.filter((family) => family === "elemental" ||
                                    /^elemental-(?:heat|cold|electricity|toxin)$/.test(family))).sort().join("+"),
                            ].join("=>");
                            if (elementalStatusCriticalPairs.has(signature) || pairShortlist.includes(proposal)) continue;
                            elementalStatusCriticalPairs.add(signature);
                            if (pairShortlist.length >= pairRefineCandidateLimit +
                                ENCOUNTER_PAIR_ELEMENTAL_STATUS_TEMPO_RESERVE +
                                ENCOUNTER_PAIR_TTK_ELEMENTAL_STATUS_CRITICAL_RESERVE) break;
                            pairShortlist.push(proposal);
                            elementalStatusCriticalPairsAdded++;
                            if (elementalStatusCriticalPairsAdded >= ENCOUNTER_PAIR_TTK_ELEMENTAL_STATUS_CRITICAL_RESERVE) break;
                        }
                    }
                }
                if (goal === "windowDps") {
                    // The sustained proxy undervalues status-damage plus
                    // status-duration pairs relative to the strict damage window
                    // objective. Reserve exact-score slots for those complementary
                    // families before generic pair diversity fills the shortlist.
                    const alreadyRepresentedPairs = new Set(pairShortlist.map(incomingPairSignature));
                    let statusTailPairsAdded = 0;
                    for (const proposal of sortedPairProposals) {
                        if (statusTailPairsAdded >= ENCOUNTER_PAIR_STATUS_TAIL_RESERVE ||
                            pairShortlist.length >= pairRefineCandidateLimit) break;
                        const families = proposal.candidates.map(expectedEncounterCandidateFamilies);
                        if (!families.some((entry) => entry.includes("status-damage")) ||
                            !families.some((entry) => entry.includes("status-duration"))) continue;
                        const signature = incomingPairSignature(proposal);
                        if (alreadyRepresentedPairs.has(signature)) continue;
                        const primary = (proposalGroups.get(signature) ?? [proposal])[0];
                        if (!primary || pairShortlist.includes(primary)) continue;
                        pairShortlist.push(primary);
                        alreadyRepresentedPairs.add(signature);
                        statusTailPairsAdded++;
                    }

                    if (preserveFactionElementalPair) {
                        // A strict window can reward status-damage and critical
                        // chance together even when the sustained proxy prefers
                        // keeping elemental slots. Preserve outgoing element ×
                        // faction/base-damage transitions separately: a single
                        // proxy-best pair can otherwise hide a better outgoing
                        // slot choice from the strict-window scorer.
                        const statusCriticalElementalPairs: EncounterReplacementProposal[] = [];
                        const statusCriticalPairMatchesOutgoing = (
                            proposal: EncounterReplacementProposal,
                            elementalFamily?: string,
                            complementaryFamily?: string,
                        ) => {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (!incomingFamilies.some((families) => families.includes("status-damage")) ||
                                !incomingFamilies.some((families) => families.includes("critical"))) return false;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod &&
                                !retainedNames.has(mod.uniqueName)
                                ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })]
                                : [],
                            );
                            const outgoingElementalIndex = outgoingFamilies.findIndex((families) =>
                                elementalFamily
                                    ? families.includes(elementalFamily)
                                    : families.includes("elemental"),
                            );
                            if (outgoingElementalIndex < 0) return false;
                            return outgoingFamilies.some((families, index) => index !== outgoingElementalIndex &&
                                (complementaryFamily
                                    ? families.includes(complementaryFamily)
                                    : families.some((family) => [
                                        "base-damage", "faction-damage", "critical", "multishot",
                                    ].includes(family))),
                            );
                        };
                        const statusCriticalPairReplacesTwoElementals = (proposal: EncounterReplacementProposal) => {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (!incomingFamilies.some((families) => families.includes("status-damage")) ||
                                !incomingFamilies.some((families) => families.includes("critical"))) return false;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingElementalCount = slots.filter((mod, index) => mod &&
                                !retainedNames.has(mod.uniqueName) &&
                                expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                                    .includes("elemental"),
                            ).length;
                            return outgoingElementalCount >= 2;
                        };
                        const addStatusCriticalElementalPair = (proposal: EncounterReplacementProposal | undefined) => {
                            if (!proposal || statusCriticalElementalPairs.includes(proposal) ||
                                pairShortlist.includes(proposal) ||
                                statusCriticalElementalPairs.length >= ENCOUNTER_PAIR_STATUS_CRITICAL_ELEMENTAL_RESERVE) return;
                            statusCriticalElementalPairs.push(proposal);
                        };
                        for (const elementalFamily of [
                            "elemental-heat", "elemental-cold", "elemental-electricity",
                            "elemental-toxin", "elemental-magnetic",
                        ]) {
                            for (const complementaryFamily of ["faction-damage", "base-damage"]) {
                                addStatusCriticalElementalPair(sortedPairProposals.find((proposal) =>
                                    statusCriticalPairMatchesOutgoing(proposal, elementalFamily, complementaryFamily),
                                ));
                            }
                        }
                        // Retain the earlier two-element transition and other
                        // direct-damage pair shapes in the remaining bounded
                        // reserve after the higher-priority faction/base cases.
                        for (const proposal of sortedPairProposals) {
                            if (statusCriticalElementalPairs.length >= ENCOUNTER_PAIR_STATUS_CRITICAL_ELEMENTAL_RESERVE) break;
                            if (statusCriticalPairMatchesOutgoing(proposal) ||
                                statusCriticalPairReplacesTwoElementals(proposal)) {
                                addStatusCriticalElementalPair(proposal);
                            }
                        }
                        for (const proposal of statusCriticalElementalPairs) {
                            if (pairShortlist.length >= pairRefineCandidateLimit) break;
                            pairShortlist.push(proposal);
                        }

                        // Elemental status chance plus base damage can beat an
                        // elemental + critical pair when a shielded target pool
                        // changes the value of those effects over the window.
                        const elementalStatusBaseCriticalPair = sortedPairProposals.find((proposal) => {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            const hasElementalStatus = incomingFamilies.some((families) => families.some((family) =>
                                family.startsWith("elemental-") && family.endsWith("-status"),
                            ));
                            if (!hasElementalStatus || !incomingFamilies.some((families) => families.includes("base-damage"))) {
                                return false;
                            }
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })]
                                : [],
                            );
                            const elementalOut = outgoingFamilies.findIndex((families) => families.includes("elemental"));
                            return elementalOut >= 0 && outgoingFamilies.some((families, index) =>
                                index !== elementalOut && families.includes("critical"),
                            );
                        });
                        if (elementalStatusBaseCriticalPair && !pairShortlist.includes(elementalStatusBaseCriticalPair) &&
                            pairShortlist.length < pairRefineCandidateLimit) {
                            pairShortlist.push(elementalStatusBaseCriticalPair);
                        }

                        // Critical/fire-rate pairs can replace a faction bonus
                        // plus an existing tempo mod under the strict window's
                        // finite attack count. Preserve a small number of
                        // distinct incoming pairs because proxy-equivalent
                        // families can have different exact window scores.
                        const criticalFireRateFactionPairs: EncounterReplacementProposal[] = [];
                        const criticalFireRateIncomingPairs = new Set<string>();
                        for (const proposal of sortedPairProposals) {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (!incomingFamilies.some((families) => families.includes("critical")) ||
                                !incomingFamilies.some((families) => families.includes("fire-rate"))) continue;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })]
                                : [],
                            );
                            if (!outgoingFamilies.some((families) => families.includes("faction-damage")) ||
                                !outgoingFamilies.some((families) => families.includes("fire-rate"))) continue;
                            const incomingSignature = incomingPairSignature(proposal);
                            if (criticalFireRateIncomingPairs.has(incomingSignature)) continue;
                            criticalFireRateIncomingPairs.add(incomingSignature);
                            criticalFireRateFactionPairs.push(proposal);
                            if (criticalFireRateFactionPairs.length >= ENCOUNTER_PAIR_CRITICAL_FIRE_RATE_FACTION_RESERVE) break;
                        }
                        for (const proposal of criticalFireRateFactionPairs) {
                            if (pairShortlist.length >= pairRefineCandidateLimit) break;
                            if (!pairShortlist.includes(proposal)) pairShortlist.push(proposal);
                        }
                    }

                    // Faction and critical bonuses can combine into a strong
                    // direct-damage pair while replacing an installed faction
                    // mod and additive damage mod. Preserve one such family
                    // transition for exact scoring even when the sustained
                    // proxy ranks other incoming pairs first.
                    const factionCriticalBasePair = sortedPairProposals.find((proposal) => {
                        const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                        if (!incomingFamilies.some((families) => families.includes("faction-damage")) ||
                            !incomingFamilies.some((families) => families.includes("critical"))) return false;
                        const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                        const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                            ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                            : [],
                        );
                        return outgoingFamilies.includes("faction-damage") && outgoingFamilies.includes("base-damage");
                    });
                    if (factionCriticalBasePair && !pairShortlist.includes(factionCriticalBasePair) &&
                        pairShortlist.length < pairRefineCandidateLimit) {
                        pairShortlist.push(factionCriticalBasePair);
                    }

                    if (preserveFactionElementalPair) {
                        // Preserve a separate faction-damage + Status Chance
                        // transition for finite pool scoring. The sustained
                        // proxy can rank this below elemental/status pairs even
                        // when its exact five-second status pressure is better.
                        // Prefer the family-diverse outgoing shape that trades
                        // critical, elemental, and fire-rate effects together;
                        // otherwise fall back to the proxy-leading status pair.
                        const isFactionStatusChancePair = (proposal: EncounterReplacementProposal) => {
                            const hasFactionCandidate = proposal.candidates.some((candidate) =>
                                expectedEncounterCandidateFamilies(candidate).includes("faction-damage"),
                            );
                            const hasDistinctStatusChanceCandidate = proposal.candidates.some((candidate) =>
                                !expectedEncounterCandidateFamilies(candidate).some((family) =>
                                    family === "faction-damage" || family === "elemental",
                                ) && hasExpectedEncounterStatusChance(candidate),
                            );
                            return hasFactionCandidate && hasDistinctStatusChanceCandidate;
                        };
                        const factionStatusCriticalElementTempoPair = sortedPairProposals.find((proposal) => {
                            if (!isFactionStatusChancePair(proposal)) return false;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                                : [],
                            );
                            return outgoingFamilies.includes("critical") &&
                                outgoingFamilies.includes("elemental") && outgoingFamilies.includes("fire-rate");
                        });
                        const factionStatusChancePair = factionStatusCriticalElementTempoPair ??
                            sortedPairProposals.find(isFactionStatusChancePair);
                        if (factionStatusChancePair && !pairShortlist.includes(factionStatusChancePair) &&
                            pairShortlist.length < pairRefineCandidateLimit) {
                            pairShortlist.push(factionStatusChancePair);
                        }
                    }

                    if (preserveFactionElementalPair) {
                        // Magnetic plus heat/status can beat proxy-leading pairs
                        // against Shield or Overguard pools. Keep one exact
                        // candidate for this elemental transition before the
                        // faction/element-status reserve fills the final slot.
                        const magneticHeatStatusPair = sortedPairProposals.find((proposal) => {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            return incomingFamilies.some((families) => families.includes("elemental-magnetic")) &&
                                incomingFamilies.some((families) => families.some((family) =>
                                    family === "elemental-heat" || family === "elemental-heat-status" || family === "elemental-heat-direct",
                                ));
                        });
                        if (magneticHeatStatusPair && !pairShortlist.includes(magneticHeatStatusPair) &&
                            pairShortlist.length < pairRefineCandidateLimit) {
                            pairShortlist.push(magneticHeatStatusPair);
                        }
                    }

                    // Shield-heavy exact windows can reward a faction + elemental
                    // status pair while replacing both a critical and an element
                    // mod. Keep one such cross-family slot combination beyond the
                    // established base and status-tail pair budgets.
                    if (preserveFactionElementalPair) {
                        const secondaryFactionCandidate = rankedCandidateMoves
                            .filter((entry) => expectedEncounterCandidateFamilies(entry.candidate).includes("faction-damage"))[1];
                        const secondaryFactionCandidateKey = secondaryFactionCandidate
                            ? `${secondaryFactionCandidate.candidate.mod.uniqueName}@${secondaryFactionCandidate.candidate.rank}`
                            : null;
                        const factionElementalStatusPair = sortedPairProposals.find((proposal) => {
                            if (pairShortlist.includes(proposal)) return false;
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            const includesSecondaryFaction = !!secondaryFactionCandidateKey && proposal.candidates.some((candidate) =>
                                `${candidate.mod.uniqueName}@${candidate.rank}` === secondaryFactionCandidateKey,
                            );
                            if (!includesSecondaryFaction ||
                                !incomingFamilies.some((families, index) =>
                                    index !== proposal.candidates.findIndex((candidate) =>
                                        `${candidate.mod.uniqueName}@${candidate.rank}` === secondaryFactionCandidateKey,
                                    ) && families.some((family) => family.startsWith("elemental-") && family.endsWith("-status")),
                                )) return false;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                                : [],
                            );
                            return outgoingFamilies.includes("critical") && outgoingFamilies.includes("elemental");
                        });
                        if (factionElementalStatusPair && pairShortlist.length < pairRefineCandidateLimit) {
                            pairShortlist.push(factionElementalStatusPair);
                        }

                        // Critical upgrades can pair well against an installed
                        // multishot mod and elemental status mod even when their
                        // sustained proxy is weak. Preserve the best candidate
                        // for each primary elemental status family so a proxy
                        // winner for one element cannot crowd out the others.
                        const criticalMultishotElementalStatusPairs = new Map<string, EncounterReplacementProposal>();
                        for (const proposal of sortedPairProposals) {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (incomingFamilies.length !== 2 || !incomingFamilies.every((families) => families.includes("critical"))) {
                                continue;
                            }
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })]
                                : [],
                            );
                            const multishotIndex = outgoingFamilies.findIndex((families) => families.includes("multishot"));
                            if (multishotIndex < 0) continue;
                            for (let index = 0; index < outgoingFamilies.length; index++) {
                                if (index === multishotIndex) continue;
                                const statusFamily = outgoingFamilies[index].find((family) =>
                                    family.startsWith("elemental-") && family.endsWith("-status"),
                                );
                                if (!statusFamily || criticalMultishotElementalStatusPairs.has(statusFamily)) continue;
                                criticalMultishotElementalStatusPairs.set(statusFamily, proposal);
                            }
                            if (criticalMultishotElementalStatusPairs.size >= ENCOUNTER_PAIR_CRITICAL_MULTISHOT_ELEMENTAL_STATUS_RESERVE) {
                                break;
                            }
                        }
                        for (const proposal of criticalMultishotElementalStatusPairs.values()) {
                            if (pairShortlist.length >= pairRefineCandidateLimit) break;
                            if (!pairShortlist.includes(proposal)) pairShortlist.push(proposal);
                        }

                        if (preserveFactionElementalPair) {
                            // On shielded pools, preserve the coordinated
                            // elemental-status plus multishot transition when
                            // it replaces two installed elemental mods. The
                            // sustained proxy can underrank this pair even
                            // though its exact finite-window score improves.
                            const multishotElementalStatusPairs = new Map<string, EncounterReplacementProposal>();
                            for (const proposal of sortedPairProposals) {
                                const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                                if (incomingFamilies.length !== 2) continue;
                                const multishotIndex = incomingFamilies.findIndex((families) => families.includes("multishot"));
                                if (multishotIndex < 0) continue;
                                const statusFamilies = incomingFamilies[1 - multishotIndex]?.filter((family) =>
                                    family.startsWith("elemental-") && family.endsWith("-status"),
                                ) ?? [];
                                if (statusFamilies.length === 0) continue;
                                const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                                const outgoingElementalFamilies = slots.flatMap((mod, index) => mod &&
                                    !retainedNames.has(mod.uniqueName)
                                    ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                                        .filter((family) => /^elemental-(?:heat|cold|electricity|toxin|magnetic|viral|corrosive|radiation|blast|gas|void|tau)$/.test(family))
                                    : [],
                                ).sort();
                                if (outgoingElementalFamilies.length < 2) continue;
                                for (const statusFamily of statusFamilies) {
                                    const key = [
                                        proposal.candidates[multishotIndex]?.mod.uniqueName ?? "",
                                        statusFamily,
                                        outgoingElementalFamilies.join("+"),
                                    ].join("|");
                                    if (!multishotElementalStatusPairs.has(key)) {
                                        multishotElementalStatusPairs.set(key, proposal);
                                    }
                                }
                                if (multishotElementalStatusPairs.size >= ENCOUNTER_PAIR_MULTISHOT_ELEMENTAL_STATUS_RESERVE) {
                                    break;
                                }
                            }
                            for (const proposal of multishotElementalStatusPairs.values()) {
                                if (pairShortlist.length >= pairRefineCandidateLimit) break;
                                if (!pairShortlist.includes(proposal)) pairShortlist.push(proposal);
                            }
                        }
                    }
                }
                if (goal === "windowDps") {
                    // Proxy-equivalent mods can interact with slot capacity and
                    // exact five-second event counts. Preserve a few legal pairs
                    // whose incoming and outgoing effect-family multisets match;
                    // broad cross-family reserves otherwise crowd out these
                    // same-family substitutions before exact scoring.
                    const representedSameFamilyPairs = new Set(pairShortlist.map(pairFamilySignature));
                    let sameFamilyPairsAdded = 0;
                    for (const proposal of sortedPairProposals) {
                        if (sameFamilyPairsAdded >= WINDOW_DPS_SAME_FAMILY_PAIR_RESERVE ||
                            pairShortlist.length >= pairRefineCandidateLimit) break;
                        const incomingFamilies = proposal.candidates
                            .map((candidate) => expectedEncounterCandidateFamilies(candidate).sort().join("+"))
                            .sort();
                        const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                        const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                            ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit }).sort().join("+")]
                            : [],
                        ).sort();
                        if (incomingFamilies.join("::") !== outgoingFamilies.join("::")) continue;
                        const signature = pairFamilySignature(proposal);
                        if (representedSameFamilyPairs.has(signature) || pairShortlist.includes(proposal)) continue;
                        representedSameFamilyPairs.add(signature);
                        pairShortlist.push(proposal);
                        sameFamilyPairsAdded++;
                    }

                    if (preserveFactionElementalPair) {
                        // On pool targets, preserving multishot while replacing
                        // an additive-damage slot with a critical-chance slot
                        // can improve the capped finite window even when the
                        // sustained proxy prefers the installed base damage.
                        const criticalMultishotBasePair = sortedPairProposals.find((proposal) => {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (!incomingFamilies.some((families) => families.includes("critical")) ||
                                !incomingFamilies.some((families) => families.includes("multishot"))) return false;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                                : [],
                            );
                            return outgoingFamilies.includes("multishot") && outgoingFamilies.includes("base-damage");
                        });
                        if (criticalMultishotBasePair && !pairShortlist.includes(criticalMultishotBasePair) &&
                            pairShortlist.length < pairRefineCandidateLimit) {
                            pairShortlist.push(criticalMultishotBasePair);
                        }

                    }
                }
                const pairThemes = new Set(pairShortlist.map((proposal) => proposal.elementTheme));
                const pairFamilies = new Set(pairShortlist.map(pairFamilySignature));
                // Reserve distinct incoming-effect mixes before adding more
                // elemental themes. Theme diversity can otherwise consume the
                // whole exact-score budget before a low-proxy tempo/element pair
                // reaches finite-TTK scoring.
                for (const proposal of sortedPairProposals) {
                    if (pairShortlist.length >= pairRefineCandidateLimit) break;
                    const family = pairFamilySignature(proposal);
                    if (!family || pairFamilies.has(family)) continue;
                    pairFamilies.add(family);
                    pairShortlist.push(proposal);
                }
                for (const proposal of sortedPairProposals) {
                    if (pairShortlist.length >= pairRefineCandidateLimit) break;
                    if (!proposal.elementTheme || pairThemes.has(proposal.elementTheme)) continue;
                    pairThemes.add(proposal.elementTheme);
                    pairShortlist.push(proposal);
                }
                if (pairShortlist.length < pairRefineCandidateLimit) {
                    const included = new Set(pairShortlist);
                    for (const proposal of sortedPairProposals) {
                        if (pairShortlist.length >= pairRefineCandidateLimit) break;
                        if (included.has(proposal)) continue;
                        included.add(proposal);
                        pairShortlist.push(proposal);
                    }
                }
                refreshJointArcaneProxies(pairShortlist, singleCandidateFamilies);
                for (const proposal of pairShortlist) {
                    const evaluation = scoreProposal(proposal);
                    candidatesEvaluated++;
                    if (isFiniteObjectiveBetter(goal, evaluation.score, best)) {
                        best = evaluation.score;
                        bestProposal = proposal;
                        bestProposalArcaneEffect = evaluation.arcaneEffect;
                    }
                }
            }
        }
        if (!bestProposal && isFiniteEncounterGoal(goal)) {
            // A full slot can be a poor use of capacity when the best finite
            // build is one fewer mod at a higher rank. Removing the low-value
            // slot and ranking up an installed mod is a joint move: neither
            // half has to improve the score on its own, so single-mod
            // refinement cannot discover it.
            const rankReallocationProposals = new Map<string, EncounterReplacementProposal>();
            const currentEntries = slots.flatMap((mod, index) => mod
                ? [{ mod, rank: ranks[index] ?? mod.fusionLimit, index }]
                : [],
            );
            const upgradesByMod = new Map<string, Candidate[]>();
            for (const entry of currentEntries) {
                for (const candidate of candidates) {
                    if (candidate.mod.uniqueName !== entry.mod.uniqueName || candidate.rank <= entry.rank) continue;
                    const upgrades = upgradesByMod.get(entry.mod.uniqueName) ?? [];
                    upgrades.push(candidate);
                    upgradesByMod.set(entry.mod.uniqueName, upgrades);
                }
            }

            for (const outgoing of currentEntries) {
                if (lockedSlots[outgoing.index]) continue;
                for (const upgradeEntry of currentEntries) {
                    if (upgradeEntry.index === outgoing.index || lockedSlots[upgradeEntry.index]) continue;
                    const upgrades = upgradesByMod.get(upgradeEntry.mod.uniqueName) ?? [];
                    for (const upgrade of upgrades) {
                        const retainedEntries = currentEntries.filter((entry) => entry.index !== outgoing.index);
                        const trialMods = retainedEntries.map((entry) => entry.mod);
                        const trialRanks = retainedEntries.map((entry) =>
                            entry.index === upgradeEntry.index ? upgrade.rank : entry.rank,
                        );
                        const assigned = assignModsToSlots(
                            trialMods,
                            trialRanks,
                            assignmentPolarities,
                            slots.length,
                            allowForma,
                            opts.maxFormaCount,
                        );
                        const trialPolarities = allowForma
                            ? minimizePolaritiesByCapacity(
                                defaultPolarities,
                                assigned.slotMods,
                                assigned.slotRanks,
                                capacityConfig,
                                capacitySlots,
                                undefined,
                                opts.maxFormaCount,
                                opts.lockedSlotMask ?? [],
                            ).mainPolarities
                            : assigned.resultPolarities;
                        if (capacityConfig && !fitsCapacity(
                            assigned.slotMods,
                            assigned.slotRanks,
                            capacityConfig,
                            trialPolarities,
                            capacitySlots,
                        )) continue;

                        const signature = getBeamStateSignature(assigned.slotMods, assigned.slotRanks, true);
                        if (rankReallocationProposals.has(signature)) continue;
                        const proposalArcaneEffect = selectProposalArcaneEffect(assigned.slotMods, assigned.slotRanks);
                        rankReallocationProposals.set(signature, {
                            slots: assigned.slotMods,
                            ranks: assigned.slotRanks,
                            polarities: trialPolarities,
                            arcaneEffect: proposalArcaneEffect,
                            proxyScore: scoreSlots(
                                weapon,
                                assigned.slotMods,
                                assigned.slotRanks,
                                goal === "timeToKill" ? "scaling" : goal,
                                targetFaction,
                                proposalArcaneEffect,
                                [...preEquippedEffects, ...extraEffects],
                                opts.conditionalState,
                                opts.targetProfileOverride,
                                undefined,
                                opts.meleeStanceCombo,
                            ),
                            elementTheme: expectedEncounterElementTheme(weapon, assigned.slotMods, assigned.slotRanks),
                            elementTransition: "",
                            replacedModUniqueName: outgoing.mod.uniqueName,
                            candidates: [upgrade],
                        });
                    }
                }
            }

            const rankedReallocations = [...rankReallocationProposals.values()]
                .sort((left, right) => right.proxyScore - left.proxyScore)
                .slice(0, ENCOUNTER_RANK_REALLOCATION_PROXY_SHORTLIST);
            for (const proposal of rankedReallocations) {
                const evaluation = scoreProposal(proposal);
                candidatesEvaluated++;
                if (isFiniteObjectiveBetter(goal, evaluation.score, best)) {
                    best = evaluation.score;
                    bestProposal = proposal;
                    bestProposalArcaneEffect = evaluation.arcaneEffect;
                }
            }
        }
        if (!bestProposal && !highOrderTtkSearchUsed && goal === "timeToKill") {
            const targetPools = getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride);
            const nonEmptyPoolCount = [targetPools.health, targetPools.shields, targetPools.overguard]
                .filter((pool) => pool > 0).length;
            const mutableSlotIndexes = slots.flatMap((mod, index) => mod && !lockedSlots[index] ? [index] : []);
            if (
                current.timeToKillSeconds !== null &&
                current.attacks >= ENCOUNTER_TTK_MULTI_SWAP_MIN_ATTACKS &&
                nonEmptyPoolCount >= 2 &&
                mutableSlotIndexes.length >= ENCOUNTER_TTK_MULTI_SWAP_SIZE
            ) {
                highOrderTtkSearchUsed = true;
                // A one- or two-mod local optimum can still hide a strong finite
                // encounter package. Reuse the wider candidate pool built for
                // pair search: a candidate can be important in a package even
                // when proxy ranking omitted its one-mod proposal. Preserve
                // useful incoming families, then exact-score a small neighborhood.
                const rankedCandidateMoves = rankedCandidateMovesForHighOrder ?? [];
                const highOrderCandidates: Candidate[] = [];
                const highOrderCandidateNames = new Set<string>();
                const addHighOrderCandidate = (entry: { candidate: Candidate }) => {
                    const name = entry.candidate.mod.uniqueName;
                    if (highOrderCandidateNames.has(name) || highOrderCandidates.length >= ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT) return;
                    highOrderCandidateNames.add(name);
                    highOrderCandidates.push(entry.candidate);
                };
                // Keep the finite-search families that most often complement one
                // another available together before filling by proxy rank.
                const familyPriority = [
                    "multishot", "tempo-damage-tradeoff", "base-damage", "status-damage",
                    "status", "elemental-cold-status", "faction-damage", "critical",
                    "elemental-toxin-status", "elemental-heat-status", "elemental-electricity-status",
                    "status-duration", "elemental-electricity",
                    "elemental-heat", "elemental-cold", "elemental-toxin", "weapon-tempo", "elemental",
                ];
                // Status duration and several distinct elements can jointly
                // outperform direct damage even when each swap scores poorly.
                // Reserve these families whenever the candidate pool supports
                // a duration mod and at least three distinct primary elements.
                const availableFamilies = new Set(rankedCandidateMoves.flatMap((move) =>
                    expectedEncounterCandidateFamilies(move.candidate)));
                if (availableFamilies.has("status-duration") &&
                    ["elemental-heat", "elemental-cold", "elemental-electricity", "elemental-toxin"]
                        .filter((family) => availableFamilies.has(family)).length >= 3) {
                    for (const family of ["status-duration", "elemental-electricity", "elemental-cold", "elemental-toxin", "elemental-heat"]) {
                        const entry = rankedCandidateMoves.find((move) =>
                            !highOrderCandidateNames.has(move.candidate.mod.uniqueName) &&
                            expectedEncounterCandidateFamilies(move.candidate).includes(family));
                        if (entry) addHighOrderCandidate(entry);
                    }
                }
                for (const family of familyPriority) {
                    for (const candidate of rankedCandidateMoves) {
                        if (!expectedEncounterCandidateFamilies(candidate.candidate).includes(family) ||
                            highOrderCandidateNames.has(candidate.candidate.mod.uniqueName)) continue;
                        addHighOrderCandidate(candidate);
                        break;
                    }
                    if (highOrderCandidates.length >= ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT) break;
                }
                for (const entry of rankedCandidateMoves) {
                    if (highOrderCandidates.length >= ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT) break;
                    addHighOrderCandidate(entry);
                }

                if (highOrderCandidates.length >= ENCOUNTER_TTK_MULTI_SWAP_SIZE) {
                    const incomingCombos = chooseCandidateCombos(
                        highOrderCandidates,
                        ENCOUNTER_TTK_MULTI_SWAP_SIZE,
                    );
                    const outgoingCombos = chooseIndexCombos(
                        mutableSlotIndexes.length,
                        ENCOUNTER_TTK_MULTI_SWAP_SIZE,
                    );
                    const highOrderProposals = new Map<string, EncounterReplacementProposal>();
                    for (const outgoingCombo of outgoingCombos) {
                        const outgoingIndexes = outgoingCombo.map((index) => mutableSlotIndexes[index]);
                        for (const incomingCombo of incomingCombos) {
                            const elementPositions = incomingCombo.flatMap((candidate, index) =>
                                hasPrimaryElementContribution(candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect)
                                    ? [index]
                                    : [],
                            );
                            const incomingOrders: Candidate[][] = [incomingCombo];
                            const incomingFamilies = incomingCombo.map(expectedEncounterCandidateFamilies);
                            const packageElements = new Set(incomingFamilies.flatMap((families) => families.flatMap((family) => {
                                const match = /^elemental-(heat|cold|electricity|toxin)(?:-status)?$/.exec(family);
                                return match ? [match[1]] : [];
                            })));
                            const hasStatusDuration = incomingFamilies.some((families) => families.includes("status-duration"));
                            if (hasStatusDuration && packageElements.size >= 3 && elementPositions.length > 2) {
                                const permutations: Candidate[][] = [];
                                const permute = (remaining: Candidate[], ordered: Candidate[]) => {
                                    if (remaining.length === 0) {
                                        const order = [...incomingCombo];
                                        for (let index = 0; index < elementPositions.length; index++) {
                                            order[elementPositions[index]] = ordered[index];
                                        }
                                        permutations.push(order);
                                        return;
                                    }
                                    for (let index = 0; index < remaining.length; index++) {
                                        permute(
                                            [...remaining.slice(0, index), ...remaining.slice(index + 1)],
                                            [...ordered, remaining[index]],
                                        );
                                    }
                                };
                                permute(elementPositions.map((index) => incomingCombo[index]), []);
                                incomingOrders.splice(0, incomingOrders.length, ...permutations);
                            } else if (elementPositions.length > 1) {
                                const reversedElementOrder = [...incomingCombo];
                                const reversedElements = elementPositions
                                    .map((index) => incomingCombo[index])
                                    .reverse();
                                for (let index = 0; index < elementPositions.length; index++) {
                                    reversedElementOrder[elementPositions[index]] = reversedElements[index];
                                }
                                incomingOrders.push(reversedElementOrder);
                            }
                            for (const orderedIncoming of incomingOrders) {
                                const trialSlots = [...slots];
                                const trialRanks = [...ranks];
                                for (let index = 0; index < outgoingIndexes.length; index++) {
                                    const slotIndex = outgoingIndexes[index];
                                    trialSlots[slotIndex] = orderedIncoming[index].mod;
                                    trialRanks[slotIndex] = orderedIncoming[index].rank;
                                }
                                const selectedMods = trialSlots.filter((mod): mod is ModEntry => !!mod);
                                const uniqueNames = selectedMods.map((mod) => mod.uniqueName);
                                const incompatibilityGroups = selectedMods
                                    .map((mod) => mod.incompatibilityGroup)
                                    .filter(Boolean);
                                if (new Set(uniqueNames).size !== uniqueNames.length ||
                                    new Set(incompatibilityGroups).size !== incompatibilityGroups.length) continue;

                                const selectedRanks = trialSlots.flatMap((mod, index) => mod
                                    ? [trialRanks[index] ?? mod.fusionLimit]
                                    : [],
                                );
                                const assigned = assignModsToSlots(
                                    selectedMods,
                                    selectedRanks,
                                    assignmentPolarities,
                                    slots.length,
                                    allowForma,
                                    opts.maxFormaCount,
                                );
                                const trialPolarities = allowForma
                                    ? minimizePolaritiesByCapacity(
                                        defaultPolarities,
                                        assigned.slotMods,
                                        assigned.slotRanks,
                                        capacityConfig,
                                        capacitySlots,
                                        undefined,
                                        opts.maxFormaCount,
                                        opts.lockedSlotMask ?? [],
                                    ).mainPolarities
                                    : assigned.resultPolarities;
                                if (capacityConfig && !fitsCapacity(
                                    assigned.slotMods,
                                    assigned.slotRanks,
                                    capacityConfig,
                                    trialPolarities,
                                    capacitySlots,
                                )) continue;

                                const signature = getBeamStateSignature(assigned.slotMods, assigned.slotRanks, true);
                                if (highOrderProposals.has(signature)) continue;
                                const incomingFamilies = orderedIncoming
                                    .map((candidate) => expectedEncounterCandidateFamilies(candidate).sort().join("+"))
                                    .sort();
                                const proposal: EncounterReplacementProposal = {
                                    slots: assigned.slotMods,
                                    ranks: assigned.slotRanks,
                                    polarities: trialPolarities,
                                    arcaneEffect: currentArcaneEffect,
                                    proxyScore: scoreSlots(
                                        weapon,
                                        assigned.slotMods,
                                        assigned.slotRanks,
                                        "scaling",
                                        targetFaction,
                                        currentArcaneEffect,
                                        [...preEquippedEffects, ...extraEffects],
                                        opts.conditionalState,
                                        opts.targetProfileOverride,
                                        undefined,
                                        opts.meleeStanceCombo,
                                    ),
                                    elementTheme: expectedEncounterElementTheme(weapon, assigned.slotMods, assigned.slotRanks),
                                    elementTransition: incomingFamilies.join("::"),
                                    replacedModUniqueName: outgoingIndexes
                                        .map((index) => slots[index]?.uniqueName ?? "")
                                        .join("|"),
                                    candidates: orderedIncoming,
                                };
                                highOrderProposals.set(signature, proposal);
                            }
                        }
                    }

                    const rankedHighOrderProposals = [...highOrderProposals.values()]
                        .sort((left, right) => right.proxyScore - left.proxyScore);
                    const highOrderShortlist: EncounterReplacementProposal[] = [];
                    const includedHighOrderFamilies = new Set<string>();
                    // Duration can amplify several independent DoT families at
                    // once, but its sustained proxy often ranks below direct
                    // damage candidates. Reserve exact slots for distinct
                    // duration + three-primary-element family combinations.
                    const statusDurationElementPackages = new Map<string, EncounterReplacementProposal>();
                    const statusDurationElementTailPackages = new Map<string, EncounterReplacementProposal>();
                    for (const proposal of rankedHighOrderProposals) {
                        const families = proposal.candidates.map(expectedEncounterCandidateFamilies);
                        const hasStatusDuration = families.some((entry) => entry.includes("status-duration"));
                        const primaryElements = new Set(families.flatMap((entry) => entry.flatMap((family) => {
                            const match = /^elemental-(heat|cold|electricity|toxin)(?:-status)?$/.exec(family);
                            return match ? [match[1]] : [];
                        })));
                        const elementOrder = proposal.slots.flatMap((mod, index) => {
                            if (!mod) return [];
                            const orderedFamilies = expectedEncounterCandidateFamilies({
                                mod,
                                rank: proposal.ranks[index] ?? mod.fusionLimit,
                            }).filter((family) => /^elemental-(heat|cold|electricity|toxin)(?:-status)?$/.test(family));
                            return orderedFamilies.length ? [orderedFamilies.sort().join("+")] : [];
                        });
                        const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                        const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                            ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                            : [],
                        ).sort();
                        const incomingSignature = proposal.candidates
                            .map((candidate) => `${candidate.mod.uniqueName}@${candidate.rank}`)
                            .sort()
                            .join("|");
                        const packageSignature = `${proposal.elementTransition}::${incomingSignature}::${elementOrder.join(">")}::${outgoingFamilies.join("+")}`;
                        if (hasStatusDuration && primaryElements.size >= 3 &&
                            !statusDurationElementPackages.has(packageSignature)) {
                            statusDurationElementPackages.set(packageSignature, proposal);
                        }
                        const outgoingPrimaryElementCount = slots.reduce((count, mod, index) => {
                            if (!mod || retainedNames.has(mod.uniqueName)) return count;
                            const rank = ranks[index] ?? mod.fusionLimit;
                            return count + Number(hasPrimaryElementContribution(mod.effectsByRank[rank] ?? mod.effect));
                        }, 0);
                        const hasOutgoingStatusSynergy = outgoingFamilies.some((family) =>
                            family === "status" || family === "status-damage" || family === "base-damage",
                        );
                        if (hasStatusDuration && primaryElements.size >= 3 && outgoingPrimaryElementCount >= 2 &&
                            hasOutgoingStatusSynergy && !statusDurationElementTailPackages.has(packageSignature)) {
                            statusDurationElementTailPackages.set(packageSignature, proposal);
                        }
                    }
                    for (const proposal of statusDurationElementTailPackages.values()) {
                        if (highOrderShortlist.length >= ENCOUNTER_TTK_MULTI_SWAP_STATUS_DURATION_ELEMENT_TAIL_RESERVE_LIMIT) break;
                        highOrderShortlist.push(proposal);
                        includedHighOrderFamilies.add(proposal.elementTransition);
                    }
                    for (const proposal of statusDurationElementPackages.values()) {
                        if (highOrderShortlist.length >= ENCOUNTER_TTK_MULTI_SWAP_STATUS_DURATION_ELEMENT_RESERVE_LIMIT) break;
                        if (highOrderShortlist.includes(proposal)) continue;
                        highOrderShortlist.push(proposal);
                        includedHighOrderFamilies.add(proposal.elementTransition);
                    }
                    for (const proposal of rankedHighOrderProposals) {
                        if (highOrderShortlist.length >= ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT) break;
                        if (includedHighOrderFamilies.has(proposal.elementTransition)) continue;
                        includedHighOrderFamilies.add(proposal.elementTransition);
                        highOrderShortlist.push(proposal);
                    }
                    if (highOrderShortlist.length < ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT) {
                        const included = new Set(highOrderShortlist);
                        for (const proposal of rankedHighOrderProposals) {
                            if (highOrderShortlist.length >= ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT) break;
                            if (included.has(proposal)) continue;
                            included.add(proposal);
                            highOrderShortlist.push(proposal);
                        }
                    }
                    refreshJointArcaneProxies(highOrderShortlist, familyPriority);
                    for (const proposal of highOrderShortlist) {
                        const evaluation = scoreProposal(proposal);
                        candidatesEvaluated++;
                        if (isFiniteObjectiveBetter(goal, evaluation.score, best)) {
                            best = evaluation.score;
                            bestProposal = proposal;
                            bestProposalArcaneEffect = evaluation.arcaneEffect;
                        }
                    }
                }
            }
        }
        if (!bestProposal) {
            if (goal === "windowDps" && pass < ENCOUNTER_WINDOW_DPS_REFINE_PASSES) {
                // A proxy shortlist can stall before its reserved exact
                // neighborhood passes. Jump straight to those passes instead
                // of stopping with an unverified local neighborhood.
                pass = ENCOUNTER_WINDOW_DPS_REFINE_PASSES - 1;
                continue;
            }
            break;
        }
        slots = [...bestProposal.slots];
        ranks = [...bestProposal.ranks];
        polarities = [...bestProposal.polarities];
        current = best;
        currentArcaneEffect = bestProposalArcaneEffect;
        refined = true;
    }

    if (goal === "windowDps" && hasMagneticDefensePool(targetFaction, opts.targetProfileOverride)) {
        // Magnetic status can make an elemental slot less valuable against a
        // Shield/Overguard pool, while faction damage boosts the resulting
        // encounter output. Check this small cross-family neighborhood after
        // the main bounded shortlist so it cannot displace its other families.
        const factionCandidatesByMod = new Map<string, Candidate>();
        for (const candidate of candidates) {
            if (!expectedEncounterCandidateFamilies(candidate).includes("faction-damage")) continue;
            const prior = factionCandidatesByMod.get(candidate.mod.uniqueName);
            if (!prior || candidate.rank > prior.rank) factionCandidatesByMod.set(candidate.mod.uniqueName, candidate);
        }
        const factionCandidates = [...factionCandidatesByMod.values()]
            .sort((left, right) => {
                const leftEffect = left.mod.effectsByRank[left.rank] ?? left.mod.effect;
                const rightEffect = right.mod.effectsByRank[right.rank] ?? right.mod.effect;
                return Number(rightEffect.factionDamageBonus ?? 0) - Number(leftEffect.factionDamageBonus ?? 0) ||
                    right.rank - left.rank || left.mod.uniqueName.localeCompare(right.mod.uniqueName);
            })
            .slice(0, ENCOUNTER_MAGNETIC_DEFENSE_FACTION_CANDIDATE_LIMIT);
        const elementalSlots = slots.flatMap((mod, index) => mod && !lockedSlots[index] &&
            expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit }).includes("elemental")
            ? [{ index }]
            : [],
        );
        let bestDefenseProposal: {
            slots: (ModEntry | null)[];
            ranks: number[];
            polarities: string[];
            score: typeof current;
            arcaneEffect: Partial<ModEffect> | null;
        } | null = null;
        let bestDefenseScore = current;
        for (const candidate of factionCandidates) {
            for (const outgoing of elementalSlots) {
                if (slots.some((mod, index) => index !== outgoing.index && mod &&
                    (mod.uniqueName === candidate.mod.uniqueName ||
                        (!!mod.incompatibilityGroup && mod.incompatibilityGroup === candidate.mod.incompatibilityGroup)))) {
                    continue;
                }
                const trialSlots = [...slots];
                const trialRanks = [...ranks];
                trialSlots[outgoing.index] = candidate.mod;
                trialRanks[outgoing.index] = candidate.rank;
                const selectedMods = trialSlots.filter((mod): mod is ModEntry => !!mod);
                const selectedRanks = trialSlots.flatMap((mod, index) => mod ? [trialRanks[index] ?? mod.fusionLimit] : []);
                const assigned = assignModsToSlots(
                    selectedMods,
                    selectedRanks,
                    assignmentPolarities,
                    slots.length,
                    allowForma,
                    opts.maxFormaCount,
                );
                const trialPolarities = allowForma
                    ? minimizePolaritiesByCapacity(
                        defaultPolarities,
                        assigned.slotMods,
                        assigned.slotRanks,
                        capacityConfig,
                        capacitySlots,
                        undefined,
                        opts.maxFormaCount,
                        opts.lockedSlotMask ?? [],
                    ).mainPolarities
                    : assigned.resultPolarities;
                if (capacityConfig && !fitsCapacity(
                    assigned.slotMods,
                    assigned.slotRanks,
                    capacityConfig,
                    trialPolarities,
                    capacitySlots,
                )) continue;
                const proposalArcaneEffect = selectProposalArcaneEffect(assigned.slotMods, assigned.slotRanks);
                const evaluation = exactScore(assigned.slotMods, assigned.slotRanks, proposalArcaneEffect);
                candidatesEvaluated++;
                if (!isFiniteObjectiveBetter(goal, evaluation, bestDefenseScore)) continue;
                bestDefenseScore = evaluation;
                bestDefenseProposal = {
                    slots: assigned.slotMods,
                    ranks: assigned.slotRanks,
                    polarities: trialPolarities,
                    score: evaluation,
                    arcaneEffect: proposalArcaneEffect,
                };
            }
        }
        if (bestDefenseProposal) {
            slots = [...bestDefenseProposal.slots];
            ranks = [...bestDefenseProposal.ranks];
            polarities = [...bestDefenseProposal.polarities];
            current = bestDefenseProposal.score;
            currentArcaneEffect = bestDefenseProposal.arcaneEffect;
            refined = true;
        }
    }

    const closeExactNeighbors = () => {
        // Bounded proxy and high-order searches can miss a legal one-mod move.
        // Close Expected TTK searches and recheck fixed-window winners after
        // alternate seeds and coordinated elemental replacements.
        const passes = goal === "timeToKill" ? ENCOUNTER_TTK_FINAL_EXACT_NEIGHBOR_PASSES : 2;
        for (let pass = 0; pass < passes; pass++) {
            let bestScore = current;
            let bestSlots = slots;
            let bestRanks = ranks;
            let bestPolarities = polarities;
            const seen = new Set<string>([
                getBeamStateSignature(
                    slots.filter((mod): mod is ModEntry => !!mod),
                    slots.flatMap((mod, index) => mod ? [ranks[index]] : []),
                    true,
                ),
            ]);
            const considerExactNeighbor = (trialMods: (ModEntry | null)[], trialRanks: number[]) => {
                const selectedMods = trialMods.filter((mod): mod is ModEntry => !!mod);
                const selectedRanks = trialMods.flatMap((mod, index) => mod
                    ? [trialRanks[index] ?? mod.fusionLimit]
                    : [],
                );
                const uniqueNames = selectedMods.map((mod) => mod.uniqueName);
                const incompatibilityGroups = selectedMods.map((mod) => mod.incompatibilityGroup).filter(Boolean);
                if (new Set(uniqueNames).size !== uniqueNames.length ||
                    new Set(incompatibilityGroups).size !== incompatibilityGroups.length) return;

                const assigned = assignModsToSlots(
                    selectedMods,
                    selectedRanks,
                    assignmentPolarities,
                    slots.length,
                    allowForma,
                    opts.maxFormaCount,
                );
                const trialPolarities = allowForma
                    ? minimizePolaritiesByCapacity(
                        defaultPolarities,
                        assigned.slotMods,
                        assigned.slotRanks,
                        capacityConfig,
                        capacitySlots,
                        undefined,
                        opts.maxFormaCount,
                        opts.lockedSlotMask ?? [],
                    ).mainPolarities
                    : assigned.resultPolarities;
                if (capacityConfig && !fitsCapacity(
                    assigned.slotMods,
                    assigned.slotRanks,
                    capacityConfig,
                    trialPolarities,
                    capacitySlots,
                )) return;

                const signature = getBeamStateSignature(assigned.slotMods, assigned.slotRanks, true);
                if (seen.has(signature)) return;
                seen.add(signature);
                const evaluation = exactScore(assigned.slotMods, assigned.slotRanks, currentArcaneEffect);
                candidatesEvaluated++;
                if (!isFiniteObjectiveBetter(goal, evaluation, bestScore)) return;
                bestScore = evaluation;
                bestSlots = assigned.slotMods;
                bestRanks = assigned.slotRanks;
                bestPolarities = trialPolarities;
            };

            for (let index = 0; index < slots.length; index++) {
                if (lockedSlots[index] || !slots[index]) continue;
                const removedRanks = [...ranks];
                removedRanks[index] = 0;
                considerExactNeighbor(
                    slots.map((mod, slotIndex) => slotIndex === index ? null : mod),
                    removedRanks,
                );
                for (const candidate of candidates) {
                    const outgoing = slots[index]!;
                    const outgoingRank = ranks[index] ?? outgoing.fusionLimit;
                    if (candidate.mod.uniqueName === outgoing.uniqueName && candidate.rank === outgoingRank) continue;
                    const trialMods = [...slots];
                    const trialRanks = [...ranks];
                    trialMods[index] = candidate.mod;
                    trialRanks[index] = candidate.rank;
                    considerExactNeighbor(trialMods, trialRanks);
                }
            }
            for (let index = 0; index < slots.length; index++) {
                if (lockedSlots[index] || slots[index]) continue;
                for (const candidate of candidates) {
                    const trialMods = [...slots];
                    const trialRanks = [...ranks];
                    trialMods[index] = candidate.mod;
                    trialRanks[index] = candidate.rank;
                    considerExactNeighbor(trialMods, trialRanks);
                }
            }

            if (bestScore === current) break;
            slots = [...bestSlots];
            ranks = [...bestRanks];
            polarities = [...bestPolarities];
            current = bestScore;
            refined = true;
        }
    };
    if (goal === "timeToKill") closeExactNeighbors();

    if (
        goal === "windowDps" &&
        hasMixedFiniteDefensePools &&
        refineAlternateWindowSeeds &&
        expectedEncounterSeeds.length > EXPECTED_ENCOUNTER_SEED_LIMIT
    ) {
        // Mixed pools make strict-window value especially sensitive to finite
        // status timing. Keep the legacy top-seed basin fully refined, then
        // independently refine the next proxy-diverse seed group. Selecting
        // the best raw seed from all 24 before descent can enter a weaker basin
        // and discard a stronger result found from the original 12.
        const alternateOptions = { ...opts, optimizeArcane: false };
        const alternate = refineBuildByExpectedEncounter(
            weapon,
            initialSlots,
            initialRanks,
            initialPolarities,
            candidates,
            goal,
            alternateOptions,
            extraEffects,
            currentArcaneEffect,
            capacitySlots,
            expectedEncounterSeeds.slice(EXPECTED_ENCOUNTER_SEED_LIMIT, WINDOW_DPS_ENCOUNTER_SEED_LIMIT),
            undefined,
            false,
            exactCache,
        );
        candidatesEvaluated += alternate.candidatesEvaluated;
        if (isFiniteObjectiveBetter(goal, alternate, current)) {
            slots = alternate.slots;
            ranks = alternate.ranks;
            polarities = alternate.polarities;
            current = {
                score: alternate.score,
                timeToKillSeconds: alternate.timeToKillSeconds,
                attacks: 0,
            };
            refined = true;
        }
        refined = refined || alternate.refined;
    }

    if (goal === "windowDps" && hasMixedFiniteDefensePools && refineAlternateWindowSeeds &&
        !lockedSlots.some(Boolean) && !opts.lockedSlotMask?.some(Boolean) &&
        current.score * FIXED_WINDOW_DPS_SECONDS <
            alternateSearchTarget.health + alternateSearchTarget.shields + alternateSearchTarget.overguard - 1e-6) {
        // A three-element package can require a simultaneous base-damage change
        // to fit capacity. Single and paired moves cannot cross that boundary.
        const elementalSlots = slots.flatMap((mod, index) => {
            if (!mod) return [];
            const effect = mod.effectsByRank[ranks[index] ?? mod.fusionLimit] ?? mod.effect;
            return hasPrimaryElementContribution(effect) || (effect.magneticBonus ?? 0) > 0 ||
                (effect.viralBonus ?? 0) > 0 || (effect.corrosiveBonus ?? 0) > 0 ||
                (effect.radiationBonus ?? 0) > 0 || (effect.blastBonus ?? 0) > 0 ||
                (effect.gasBonus ?? 0) > 0 ? [index] : [];
        });
        if (elementalSlots.length === 3) {
            const highestByName = new Map<string, Candidate>();
            for (const candidate of candidates) {
                const prior = highestByName.get(candidate.mod.uniqueName);
                if (!prior || candidate.rank > prior.rank) highestByName.set(candidate.mod.uniqueName, candidate);
            }
            const elementalCandidates = [...highestByName.values()].filter((candidate) => {
                const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
                return hasPrimaryElementContribution(effect) || (effect.magneticBonus ?? 0) > 0 ||
                    (effect.viralBonus ?? 0) > 0 || (effect.corrosiveBonus ?? 0) > 0 ||
                    (effect.radiationBonus ?? 0) > 0 || (effect.blastBonus ?? 0) > 0 ||
                    (effect.gasBonus ?? 0) > 0;
            });
            const baseSlots = slots.flatMap((mod, index) => mod &&
                expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit }).includes("base-damage")
                ? [index] : []);
            const baseCandidates = [...highestByName.values()].filter((candidate) =>
                expectedEncounterCandidateFamilies(candidate).includes("base-damage"));
            const proposals: Array<{ slots: (ModEntry | null)[]; ranks: number[]; proxy: number }> = [];
            const signatures = new Set<string>();
            for (const first of elementalCandidates) for (const second of elementalCandidates) for (const third of elementalCandidates) {
                if (new Set([first.mod.uniqueName, second.mod.uniqueName, third.mod.uniqueName]).size !== 3) continue;
                const baseOptions = [null, ...baseCandidates];
                for (const base of baseOptions) {
                    for (const baseIndex of base ? baseSlots : [-1]) {
                        const trial = [...slots];
                        const trialRanks = [...ranks];
                        [first, second, third].forEach((candidate, index) => {
                            trial[elementalSlots[index]] = candidate.mod;
                            trialRanks[elementalSlots[index]] = candidate.rank;
                        });
                        if (base) { trial[baseIndex] = base.mod; trialRanks[baseIndex] = base.rank; }
                        const selected = trial.filter((mod): mod is ModEntry => !!mod);
                        if (new Set(selected.map((mod) => mod.uniqueName)).size !== selected.length ||
                            new Set(selected.map((mod) => mod.incompatibilityGroup).filter(Boolean)).size !==
                            selected.filter((mod) => !!mod.incompatibilityGroup).length) continue;
                        const signature = getBeamStateSignature(trial, trialRanks, true);
                        if (signatures.has(signature)) continue;
                        signatures.add(signature);
                        if (capacityConfig && allowForma && !fitsReassignableCapacity(selected,
                            trial.flatMap((mod, index) => mod ? [trialRanks[index]] : []), slots.length, opts)) continue;
                        proposals.push({ slots: trial, ranks: trialRanks, proxy: scoreSlots(
                            weapon, trial, trialRanks, goal, targetFaction, undefined, preEquippedEffects,
                            opts.conditionalState, opts.targetProfileOverride, undefined, opts.meleeStanceCombo,
                        ) });
                    }
                }
            }
            proposals.sort((a, b) => b.proxy - a.proxy);
            let best = current;
            let bestLayout: { slots: (ModEntry | null)[]; ranks: number[]; polarities: string[] } | null = null;
            for (const proposal of proposals.slice(0, 512)) {
                const selected = proposal.slots.filter((mod): mod is ModEntry => !!mod);
                const selectedRanks = proposal.slots.flatMap((mod, index) => mod ? [proposal.ranks[index]] : []);
                const assigned = assignModsToSlots(selected, selectedRanks, assignmentPolarities, slots.length, allowForma, opts.maxFormaCount);
                const layout = allowForma ? minimizePolaritiesByCapacity(defaultPolarities, assigned.slotMods, assigned.slotRanks,
                    capacityConfig, capacitySlots, undefined, opts.maxFormaCount, opts.lockedSlotMask ?? []).mainPolarities : assigned.resultPolarities;
                if (capacityConfig && !fitsCapacity(assigned.slotMods, assigned.slotRanks, capacityConfig, layout, capacitySlots)) continue;
                const evaluation = exactScore(assigned.slotMods, assigned.slotRanks, currentArcaneEffect);
                candidatesEvaluated++;
                if (!isFiniteObjectiveBetter(goal, evaluation, best)) continue;
                best = evaluation;
                bestLayout = { slots: assigned.slotMods, ranks: assigned.slotRanks, polarities: layout };
            }
            if (bestLayout) {
                slots = bestLayout.slots; ranks = bestLayout.ranks; polarities = bestLayout.polarities;
                current = best; refined = true;
            }
        }
    }

    if (goal === "windowDps" && hasMixedFiniteDefensePools && refineAlternateWindowSeeds &&
        !lockedSlots.some(Boolean) && !opts.lockedSlotMask?.some(Boolean) &&
        !slots.some((mod, index) => mod && expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit }).includes("faction-damage"))) {
        // A faction mod and an elemental change can jointly fit the capacity
        // budget even when neither replacement improves the current build alone.
        const highestByName = new Map<string, Candidate>();
        for (const candidate of candidates) {
            const prior = highestByName.get(candidate.mod.uniqueName);
            if (!prior || candidate.rank > prior.rank) highestByName.set(candidate.mod.uniqueName, candidate);
        }
        const faction = [...highestByName.values()].filter((candidate) =>
            expectedEncounterCandidateFamilies(candidate).includes("faction-damage"));
        const elements = [...highestByName.values()].filter((candidate) =>
            expectedEncounterCandidateFamilies(candidate).includes("elemental"));
        const proposals: Array<{ slots: (ModEntry | null)[]; ranks: number[]; proxy: number }> = [];
        const seen = new Set<string>();
        for (let left = 0; left < slots.length; left++) for (let right = 0; right < slots.length; right++) {
            if (left === right || !slots[left] || !slots[right]) continue;
            for (const factionMod of faction) for (const element of elements) {
                const trial = [...slots];
                const trialRanks = [...ranks];
                trial[left] = factionMod.mod; trialRanks[left] = factionMod.rank;
                trial[right] = element.mod; trialRanks[right] = element.rank;
                const selected = trial.filter((mod): mod is ModEntry => !!mod);
                const groups = selected.map((mod) => mod.incompatibilityGroup).filter(Boolean);
                if (new Set(selected.map((mod) => mod.uniqueName)).size !== selected.length || new Set(groups).size !== groups.length) continue;
                const signature = getBeamStateSignature(trial, trialRanks, true);
                if (seen.has(signature)) continue;
                seen.add(signature);
                if (capacityConfig && allowForma && !fitsReassignableCapacity(selected,
                    trial.flatMap((mod, index) => mod ? [trialRanks[index]] : []), slots.length, opts)) continue;
                proposals.push({ slots: trial, ranks: trialRanks, proxy: scoreSlots(
                    weapon, trial, trialRanks, goal, targetFaction, undefined, preEquippedEffects,
                    opts.conditionalState, opts.targetProfileOverride, undefined, opts.meleeStanceCombo,
                ) });
            }
        }
        proposals.sort((a, b) => b.proxy - a.proxy);
        let best = current;
        let layout: { slots: (ModEntry | null)[]; ranks: number[]; polarities: string[]; arcane: Partial<ModEffect> | null } | null = null;
        for (const proposal of proposals.slice(0, 512)) {
            const selected = proposal.slots.filter((mod): mod is ModEntry => !!mod);
            const selectedRanks = proposal.slots.flatMap((mod, index) => mod ? [proposal.ranks[index]] : []);
            const assigned = assignModsToSlots(selected, selectedRanks, assignmentPolarities, slots.length, allowForma, opts.maxFormaCount);
            const polarities = allowForma ? minimizePolaritiesByCapacity(defaultPolarities, assigned.slotMods, assigned.slotRanks,
                capacityConfig, capacitySlots, undefined, opts.maxFormaCount, opts.lockedSlotMask ?? []).mainPolarities : assigned.resultPolarities;
            if (assigned.slotMods.filter(Boolean).length !== selected.length ||
                capacityConfig && !fitsCapacity(assigned.slotMods, assigned.slotRanks, capacityConfig, polarities, capacitySlots)) continue;
            const arcane = selectProposalArcaneEffect(assigned.slotMods, assigned.slotRanks);
            const evaluation = exactScore(assigned.slotMods, assigned.slotRanks, arcane);
            candidatesEvaluated++;
            if (!isFiniteObjectiveBetter(goal, evaluation, best)) continue;
            best = evaluation;
            layout = { slots: assigned.slotMods, ranks: assigned.slotRanks, polarities, arcane };
        }
        if (layout) {
            slots = layout.slots; ranks = layout.ranks; polarities = layout.polarities;
            current = best; currentArcaneEffect = layout.arcane; refined = true;
        }
    }

    if (goal === "windowDps" && hasMixedFiniteDefensePools && refineAlternateWindowSeeds) {
        // Two elemental replacements can change the combined damage types and
        // their order. Proxy-ranked pairs can miss both incoming cards, so
        // check the bounded primary-element pairs directly after refinement.
        const elementalByMod = new Map<string, Candidate>();
        for (const candidate of candidates) {
            const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
            if (!hasPrimaryElementContribution(effect)) continue;
            const prior = elementalByMod.get(candidate.mod.uniqueName);
            if (!prior || candidate.rank > prior.rank) elementalByMod.set(candidate.mod.uniqueName, candidate);
        }
        const elementalCandidates = [...elementalByMod.values()];
        const elementalSlots = slots.flatMap((mod, index) => {
            if (!mod || lockedSlots[index]) return [];
            const effect = mod.effectsByRank[ranks[index] ?? mod.fusionLimit] ?? mod.effect;
            return hasPrimaryElementContribution(effect) || (effect.magneticBonus ?? 0) > 0 ||
                (effect.viralBonus ?? 0) > 0 || (effect.corrosiveBonus ?? 0) > 0 ||
                (effect.radiationBonus ?? 0) > 0 || (effect.blastBonus ?? 0) > 0 ||
                (effect.gasBonus ?? 0) > 0 ? [index] : [];
        });
        const seen = new Set<string>();
        let bestPair: { slots: (ModEntry | null)[]; ranks: number[]; polarities: string[] } | null = null;
        let best = current;
        let checked = 0;
        const maxElementPairChecks = 512;
        for (let left = 0; left < elementalSlots.length && checked < maxElementPairChecks; left++) {
            for (let right = left + 1; right < elementalSlots.length && checked < maxElementPairChecks; right++) {
                for (const first of elementalCandidates) {
                    for (const second of elementalCandidates) {
                        if (checked >= maxElementPairChecks || first.mod.uniqueName === second.mod.uniqueName) continue;
                        const trialSlots = [...slots];
                        const trialRanks = [...ranks];
                        trialSlots[elementalSlots[left]] = first.mod;
                        trialRanks[elementalSlots[left]] = first.rank;
                        trialSlots[elementalSlots[right]] = second.mod;
                        trialRanks[elementalSlots[right]] = second.rank;
                        const selected = trialSlots.filter((mod): mod is ModEntry => !!mod);
                        const groups = selected.map((mod) => mod.incompatibilityGroup).filter(Boolean);
                        if (new Set(selected.map((mod) => mod.uniqueName)).size !== selected.length ||
                            new Set(groups).size !== groups.length) continue;
                        const signature = getBeamStateSignature(trialSlots, trialRanks, true);
                        if (seen.has(signature)) continue;
                        seen.add(signature);
                        const selectedRanks = trialSlots.flatMap((mod, index) => mod ? [trialRanks[index] ?? mod.fusionLimit] : []);
                        const assigned = assignModsToSlots(selected, selectedRanks, assignmentPolarities, slots.length, allowForma, opts.maxFormaCount);
                        const trialPolarities = allowForma
                            ? minimizePolaritiesByCapacity(defaultPolarities, assigned.slotMods, assigned.slotRanks,
                                capacityConfig, capacitySlots, undefined, opts.maxFormaCount, opts.lockedSlotMask ?? []).mainPolarities
                            : assigned.resultPolarities;
                        if (assigned.slotMods.filter(Boolean).length !== selected.length ||
                            capacityConfig && !fitsCapacity(assigned.slotMods, assigned.slotRanks, capacityConfig, trialPolarities, capacitySlots)) continue;
                        const evaluation = exactScore(assigned.slotMods, assigned.slotRanks, currentArcaneEffect);
                        checked++;
                        candidatesEvaluated++;
                        if (!isFiniteObjectiveBetter(goal, evaluation, best)) continue;
                        best = evaluation;
                        bestPair = { slots: assigned.slotMods, ranks: assigned.slotRanks, polarities: trialPolarities };
                    }
                }
            }
        }
        if (bestPair) {
            slots = bestPair.slots;
            ranks = bestPair.ranks;
            polarities = bestPair.polarities;
            current = best;
            refined = true;
        }
    }

    if (goal === "windowDps" && hasMixedFiniteDefensePools && refineAlternateWindowSeeds) {
        closeExactNeighbors();
    }
    return { slots, ranks, polarities, ...current, candidatesEvaluated, refined };
}
