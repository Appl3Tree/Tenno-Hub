import type { WeaponEntry, WeaponAttack } from "../catalog/weaponCatalog";
import type { ModEntry, ModEffect } from "../catalog/modCatalog";
import {
    getUnmodeledDamageEffectLines,
    isAcidShellsBurstContextSupported,
    isCombustionBeamBurstContextSupported,
    isThermomagneticShellsBurstContextSupported,
    isVulcanBlitzBurstContextSupported,
    ACID_SHELLS_MOD_PATH,
    COMBUSTION_BEAM_MOD_PATH,
    SWIPE_MOD_PATH,
    THERMAGNETIC_SHELLS_MOD_PATH,
    VILE_DISCHARGE_MOD_PATH,
    VULCAN_BLITZ_MOD_PATH,
} from "../catalog/modEffectUtils";
import {
    calculateBuild,
    DEFAULT_CONDITIONAL_STATE,
    normalizeCriticalPrecisionHeadshotProjectiles,
    normalizeCriticalMutationPriorKills,
    normalizeDeadlyManeuversShotsRemaining,
    normalizeNecrophagicVigorHealthDrained,
    withoutBurstOnlyConditionalAssumptions,
    type ConditionalState,
    type HitLocationDamageProfile,
    type MeleeAverageDpsParameters,
} from "./damageCalc";
import { normalizeElectricGasNeighborCounts } from "./damageRuleset";
import { findSupportedTennokaiAttackPair } from "./tennokaiTimeline";
import { normalizeExternalStatusTypes } from "./uniqueStatusRules";
import {
    ARCANE_MOD_JOINT_PROXY_SHORTLIST_LIMIT,
    ARCANE_MOD_JOINT_REFINE_PASSES,
    ENCOUNTER_MAGNETIC_DEFENSE_FACTION_CANDIDATE_LIMIT,
    ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT,
    ENCOUNTER_PAIR_REFINE_CANDIDATE_LIMIT,
    ENCOUNTER_RANK_REALLOCATION_PROXY_SHORTLIST,
    ENCOUNTER_REFINE_CANDIDATE_LIMIT,
    ENCOUNTER_REFINE_PROXY_SHORTLIST,
    ENCOUNTER_REFINE_REMOVAL_LIMIT,
    ENCOUNTER_TTK_CRITICAL_STATUS_TRANSITION_LIMIT,
    ENCOUNTER_TTK_FINAL_EXACT_NEIGHBOR_PASSES,
    ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT,
    ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT,
    ENCOUNTER_TTK_MULTI_SWAP_MIN_ATTACKS,
    ENCOUNTER_TTK_PURE_ELEMENT_TRANSITION_LIMIT,
    ENCOUNTER_TTK_REFINE_PASSES,
} from "./optimizerEncounterSearch";
import type { OptimizeGoal, TargetProfileOverride } from "./optimizerTargetProfiles";
import {
    FIXED_WINDOW_DPS_SECONDS,
    getTargetProfileAssumptions,
    makeWeaponForAttack,
    normalizeAcidShellsAverageDistanceMeters,
    normalizeAcidShellsEnemyCount,
    normalizeArcaneEffect,
    normalizeCombustionBeamAverageDistanceMeters,
    normalizeCombustionBeamEnemyCount,
    normalizeSwipeTargetCount,
    normalizeThermomagneticShellsAverageDistanceMeters,
    normalizeThermomagneticShellsEnemyCount,
    normalizeVulcanBlitzAverageDistanceMeters,
    normalizeVulcanBlitzEnemyCount,
    swipeAdditionalTargetDamageFactor,
} from "./optimizerTargetProfiles";
import { expectedEncounterScoreForEffects, scoreSlots } from "./optimizerScoring";

// ── Build reasoning ───────────────────────────────────────────────────────────

export interface BuildReasoningStep {
    modName: string;
    rank: number;
    maxRank: number;
    why: string;
    statBefore: number;
    statAfter: number;
    delta: number;
    /** Null when removing the mod leaves a zero-score baseline, so no relative percentage exists. */
    pctGain: number | null;
    /** True when this mod is the gate that makes the selected objective scoreable. */
    requiredForObjective: boolean;
}

export interface BuildReasoning {
    goal: OptimizeGoal;
    targetFaction: string;
    steps: BuildReasoningStep[];
    /** Calculated weapon-stat context that explains the selected build's main synergies. */
    buildHighlights: string[];
    arcaneStep?: {
        name: string;
        rank?: number;
        statBefore: number;
        statAfter: number;
        delta: number;
        /** Null when removing the Arcane leaves a zero-score baseline. */
        pctGain: number | null;
        why: string;
    };
    summary: string;
    winningEdge: string;
    comparisonNote: string;
}

export interface BuildExplanationOptions {
    /** Effects fixed outside the optimized main slots, such as Incarnon or Exilus. */
    baseEffects?: (ModEffect | null)[];
    /** The selected arcane's optimizer-facing effect. */
    arcaneEffect?: Partial<ModEffect> | null;
    arcaneName?: string;
    arcaneRank?: number;
    meleeStanceCombo?: MeleeAverageDpsParameters;
    objectiveEncounter?: {
        damagePerSecond: number;
        timeToKillSeconds: number | null;
        refined: boolean;
        candidatesEvaluated: number;
    };
    fixedWindowObjective?: {
        damage: number;
        damagePerSecond: number;
        windowSeconds: number;
        timeToKillSeconds: number | null;
        refined: boolean;
        candidatesEvaluated: number;
    };
    deadlineAtMs?: number;
    createDeadlineError?: () => Error;
}

function goalLabel(goal: OptimizeGoal): string {
    switch (goal) {
        case "burst": return "Burst DPS";
        case "scaling": return "Sustained DPS";
        case "timeToKill": return "Expected TTK";
        case "windowDps": return "5s attack-window DPS";
        case "meleeDps": return "Wiki Stance DPS";
        case "tennokaiDps": return "Tennokai Cycle DPS";
        case "vileDischargeDps": return "Vile Discharge Cycle DPS";
    }
}

function formatExplanationNumber(value: number, digits = 1): string {
    return Number.isFinite(value) ? String(Number(value.toFixed(digits))) : "0";
}

function formatExplanationPercent(value: number): string {
    return `${formatExplanationNumber(value * 100)}%`;
}

function joinExplanationList(values: readonly string[]): string {
    if (values.length < 2) return values[0] ?? "";
    if (values.length === 2) return `${values[0]} and ${values[1]}`;
    return `${values.slice(0, -1).join(", ")}, and ${values[values.length - 1]}`;
}

function summarizeEffectStats(effect: Partial<ModEffect>): string[] {
    const value = (key: keyof ModEffect) => Number(effect[key] ?? 0);
    const parts: string[] = [];
    const signedPercent = (bonus: number, description: string) =>
        `${bonus < 0 ? "−" : "+"}${formatExplanationPercent(Math.abs(bonus))} ${description}`;
    const addPercent = (key: keyof ModEffect, description: string) => {
        const bonus = value(key);
        if (bonus !== 0) parts.push(signedPercent(bonus, description));
    };

    addPercent("damageBonus", "base weapon damage");
    addPercent("sentientIncisionDamageBonus", "additional damage matching the selected target's weakness (kept uncombined; does not scale its matching Status Effect DoT)");
    addPercent("heavyAttackDamageBonus", "base damage on Heavy Attacks");
    addPercent("slamAttackDamageBonus", "Slam Damage on eligible melee slams");
    addPercent("critChanceBonus", "of base Critical Chance");
    addPercent("heavyAttackCritChanceBonus", "of base Critical Chance on Heavy Attacks");
    addPercent("slideAttackCritChanceBonus", "of base Critical Chance on slide attacks");
    addPercent("comboCritChanceBonus", "of base Critical Chance per combo tier above 1×");
    addPercent("finalCritChanceBonus", "percentage points of Critical Chance");
    addPercent("weakPointCritChanceBonus", "Critical Chance on weak-point hits");
    addPercent("deadlyManeuversHeadshotCritChanceBonus", "headshot Critical Chance for the next two shots after a dodge (Burst snapshot only)");
    addPercent("critMultBonus", "Critical Damage");
    addPercent("strainInfectionCritDamagePerCyst", "Critical Damage per active Strain Infection cyst (Burst only)");
    addPercent("strainFeverDamagePerCyst", "Damage per active Strain cyst on Helminth Claws (Burst only)");
    addPercent("criticalMutationCritChanceAndDamagePerKill", "Critical Chance and Critical Damage per prior kill (Burst snapshot only)");
    if (value("finalCritMultiplierBonus") !== 0) {
        parts.push(`${value("finalCritMultiplierBonus") < 0 ? "−" : "+"}${formatExplanationNumber(Math.abs(value("finalCritMultiplierBonus")))}× Critical Damage`);
    }
    addPercent("statusChanceBonus", "Status Chance");
    addPercent("areaDamageStatusChanceBonus", "Status Chance on area attacks");
    addPercent("comboStatusChanceBonus", "Status Chance per combo tier above 1×");
    addPercent("finalStatusChanceBonus", "percentage points of Status Chance");
    addPercent("multishotBonus", "Multishot");
    addPercent("multishotDamageBonus", "damage on extra projectiles");
    addPercent("fireRateBonus", "Fire Rate");
    addPercent("chargeRateBonus", "Charge Rate on eligible charged attacks");
    addPercent("attackSpeedBonus", "Melee Attack Speed");
    if (value("swipeAdditionalEnemyCount") > 0) {
        parts.push(`up to ${formatExplanationNumber(value("swipeAdditionalEnemyCount"), 0)} additional targets per Kavat Claw strike`);
    }
    if (value("swipeAttackRangeBonusMeters") > 0) {
        parts.push(`+${formatExplanationNumber(value("swipeAttackRangeBonusMeters"))}m Kavat Claw reach`);
    }
    addPercent("magazineBonus", "magazine capacity");
    if (value("magazineCapacityFlatBonus") !== 0) {
        const flatMagazineCapacity = value("magazineCapacityFlatBonus");
        parts.push(`${flatMagazineCapacity > 0 ? "+" : "−"}${formatExplanationNumber(Math.abs(flatMagazineCapacity), 0)} Magazine Capacity`);
    }
    addPercent("reloadSpeedBonus", "reload speed");
    if (value("directHitReloadSpeedBonus") > 0) {
        parts.push(`${formatExplanationPercent(value("directHitReloadSpeedBonus"))} Reload Speed for ${formatExplanationNumber(value("directHitReloadSpeedDurationSeconds"))}s after each direct grenade hit; encounter timing treats each modeled hit as the trigger, leaves the first attack unbuffed, and uses the bonus on later reloads while active`);
    }
    addPercent("statusDurationBonus", "Status Duration");
    addPercent("statusDamageBonus", "Status Damage");
    addPercent("targetStatusDamageVulnerabilityBonus", "target Status Damage vulnerability after the required Heat hit");
    addPercent("headshotMultiplierBonus", "headshot damage");
    addPercent("bodyshotDamageBonus", "bodyshot damage");
    addPercent("weakPointDamageBonus", "weak-point damage");
    if (value("springLoadedBroadheadDamageBonus") !== 0) {
        parts.push(`${signedPercent(value("springLoadedBroadheadDamageBonus"), "damage to one hit")}${value("springLoadedBroadheadMinDistanceMeters") > 0 ? ` when the target is beyond ${formatExplanationNumber(value("springLoadedBroadheadMinDistanceMeters"))}m` : " under its listed distance condition"}`);
    }
    addPercent("ammoEfficiencyBonus", "ammo efficiency");
    addPercent("directDamagePerStatusBonus", "weapon damage per distinct active status type on the target");
    addPercent("conditionOverloadDamagePerStatusBonus", "Melee Damage per distinct active status type on the target");
    addPercent("heavyAttackEfficiencyBonus", "Heavy Attack Efficiency");
    addPercent("heavyAttackWindUpBonus", "Heavy Attack wind-up speed");
    addPercent("lifeStealBonus", "health restored from damage dealt");

    const damageTypes: Array<[keyof ModEffect, string]> = [
        ["impactBonus", "Impact"], ["punctureBonus", "Puncture"], ["slashBonus", "Slash"],
        ["heatBonus", "Heat"], ["coldBonus", "Cold"], ["electricityBonus", "Electricity"],
        ["toxinBonus", "Toxin"], ["blastBonus", "Blast"], ["gasBonus", "Gas"],
        ["magneticBonus", "Magnetic"], ["viralBonus", "Viral"], ["corrosiveBonus", "Corrosive"],
        ["radiationBonus", "Radiation"], ["voidBonus", "Void"], ["tauBonus", "Tau"], ["trueBonus", "True"],
    ];
    for (const [key, type] of damageTypes) addPercent(key, `${type} damage`);

    for (const [type, chance] of Object.entries(effect.independentStatusProcChanceByType ?? {})) {
        if (typeof chance === "number" && chance > 0) {
            parts.push(`${formatExplanationPercent(chance)} base chance to add a ${type} Status Effect per hit (scales with Status Chance)`);
        }
    }
    if (value("shatteringImpactBaseArmorPerHit") > 0) {
        parts.push(`removes ${formatExplanationNumber(value("shatteringImpactBaseArmorPerHit"), 0)} base Armor per qualifying melee hit`);
    }
    if (value("punchThrough") !== 0) {
        parts.push(`${value("punchThrough") < 0 ? "−" : "+"}${formatExplanationNumber(Math.abs(value("punchThrough")))} Punch-Through`);
    }
    if (value("projectileSpeedBonus") !== 0) parts.push(signedPercent(value("projectileSpeedBonus"), "Projectile Speed"));
    if (value("accuracyBonus") !== 0) parts.push(signedPercent(value("accuracyBonus"), "Accuracy"));
    if (value("blastRadiusBonus") !== 0) parts.push(signedPercent(value("blastRadiusBonus"), "blast radius"));
    if (value("beamRangeBonus") !== 0) parts.push(signedPercent(value("beamRangeBonus"), "beam range"));
    if (value("rangeBonus") !== 0) parts.push(signedPercent(value("rangeBonus"), "weapon range"));
    if (value("comboDurationBonus") !== 0) {
        const duration = value("comboDurationBonus");
        parts.push(`${duration < 0 ? "−" : "+"}${formatExplanationNumber(Math.abs(duration))}s Combo Duration`);
    }
    if (value("comboDurationBaseBonus") !== 0) {
        parts.push(signedPercent(value("comboDurationBaseBonus"), "weapon-base Combo Duration"));
    }
    if (value("initialComboBonus") !== 0) parts.push(`+${formatExplanationNumber(value("initialComboBonus"), 0)} starting Melee Combo points`);
    if (value("comboCountChanceBonus") !== 0) parts.push(`${formatExplanationPercent(value("comboCountChanceBonus"))} chance to gain an extra Melee Combo point`);
    if (value("blockingComboCountChanceBonus") !== 0) parts.push(`${formatExplanationPercent(value("blockingComboCountChanceBonus"))} chance to gain an extra Melee Combo point per successful blocked enemy attack`);
    if (value("liftedComboCountChanceBonus") !== 0) parts.push(`${formatExplanationPercent(value("liftedComboCountChanceBonus"))} Additional Combo Count Chance on Lifted targets (Tennokai Cycle DPS assumption)`);
    if (value("firstShotMagazineDamageBonus") !== 0) {
        parts.push(signedPercent(value("firstShotMagazineDamageBonus"), "damage on the first shot after reloading"));
    }
    if (value("lastShotMagazineDamageBonus") !== 0) {
        parts.push(signedPercent(value("lastShotMagazineDamageBonus"), "damage on the final ammo-consuming shot in an eligible magazine"));
    }
    if (value("sentientSurgeMagazineRefillPerKill") > 0) {
        parts.push(`${formatExplanationPercent(value("sentientSurgeMagazineRefillPerKill"))} of the magazine refilled from reserves per qualifying kill (not scored)`);
    }
    if (value("forcedImpactProcsPerMeleeHit") > 0) {
        parts.push(`${formatExplanationNumber(value("forcedImpactProcsPerMeleeHit"), 0)} guaranteed Impact applications per eligible melee hit`);
    }
    if (effect.knockdownOnMeleeHit) parts.push("knocks down susceptible targets; the damage score does not credit this utility");
    if (effect.physicalDamageConversion) {
        parts.push(`converts base physical damage to ${effect.physicalDamageConversion[0].toUpperCase()}${effect.physicalDamageConversion.slice(1)}`);
    }
    if (effect.elementalDamageConversion) {
        parts.push(`converts primary claw elemental damage to ${effect.elementalDamageConversion[0].toUpperCase()}${effect.elementalDamageConversion.slice(1)}`);
    }
    if (effect.fireRateLocked) parts.push("locks ranged Fire Rate at the weapon's unmodified value");
    if (value("nightwatchNapalmEffect") > 0) parts.push("enables Nightwatch Napalm on eligible Ogris Rocket Explosions");
    if (value("vigilanteSetModCount") > 0) parts.push("counts as one Vigilante set piece");
    if (value("gladiatorSetModCount") > 0) parts.push("counts as one Gladiator set piece");
    if (value("niraSetModCount") > 0) parts.push("counts as one Nira's set piece");
    if (value("sacrificialSetModCount") > 0) parts.push("counts as one Sacrificial set piece");
    if (value("nextMagazineStatusChancePerShot") > 0) {
        parts.push(`${formatExplanationPercent(value("nextMagazineStatusChancePerShot"))} Status Chance added per shot in the next magazine`);
    }
    if (value("nextMagazineMultishotPerShot") > 0) {
        parts.push(`${formatExplanationPercent(value("nextMagazineMultishotPerShot"))} Multishot added per shot in the next magazine`);
    }
    if (value("nextMagazineMaxStacks") > 0) {
        parts.push(`stacks up to ${formatExplanationNumber(value("nextMagazineMaxStacks"), 0)} shots into the next magazine`);
    }
    if (value("impactStatusAppliesMagneticChance") > 0) {
        parts.push(`${formatExplanationPercent(value("impactStatusAppliesMagneticChance"))} chance for an Impact Status Effect to also apply Magnetic`);
    }
    if (value("impactStatusAppliesSlashChance") > 0) {
        parts.push(`${formatExplanationPercent(value("impactStatusAppliesSlashChance"))} chance for an Impact Status Effect to also apply Slash`);
    }
    if (value("impactStatusExtraProcLowFireRateThreshold") > 0 && value("impactStatusExtraProcLowFireRateMultiplier") > 0) {
        parts.push(`Impact-to-Status conversion is multiplied by ${formatExplanationNumber(value("impactStatusExtraProcLowFireRateMultiplier"))} below ${formatExplanationNumber(value("impactStatusExtraProcLowFireRateThreshold"))} Fire Rate`);
    }
    if (value("perHitCritChanceBonus") > 0) {
        parts.push(`${formatExplanationPercent(value("perHitCritChanceBonus"))} Critical Chance added on each later hit in the magazine; the calculated build stat averages this ramp across expected magazine hits`);
    }
    if (value("critAppliesSlashChance") > 0) {
        parts.push(`${formatExplanationPercent(value("critAppliesSlashChance"))} chance for a Critical Hit to apply Slash`);
    }
    if (value("aoeElementalStatusSpreadChance") > 0) {
        parts.push(`${formatExplanationPercent(value("aoeElementalStatusSpreadChance"))} chance for an Electricity Status Effect to spread the attack's elemental Status Effects within ${formatExplanationNumber(value("aoeElementalStatusSpreadRadius"))}m; nearby-target coverage depends on the encounter settings`);
    }
    if (effect.nonCriticalHitDamageProcs?.length) {
        for (const proc of effect.nonCriticalHitDamageProcs) {
            parts.push(`${formatExplanationPercent(proc.chance)} chance for a non-critical hit to trigger a separate ${formatExplanationNumber(1 + proc.damageBonus)}× damage hit`);
        }
    }
    if (effect.meleeComboTriggeredProcDistributions?.length) {
        for (const distribution of effect.meleeComboTriggeredProcDistributions) {
            const statusTypes = distribution.types?.map((type) => type[0].toUpperCase() + type.slice(1));
            parts.push(`${formatExplanationNumber(distribution.count, 0)} ${distribution.mode === "uniform" ? "evenly weighted" : "damage-weighted"} Status Effect roll${distribution.count === 1 ? "" : "s"} on eligible Heavy Attacks${distribution.minimumComboMultiplier > 1 ? ` at ${formatExplanationNumber(distribution.minimumComboMultiplier)}× combo or higher` : ""}${statusTypes?.length ? ` (${joinExplanationList(statusTypes)})` : ""}`);
        }
    }
    if (value("factionDamageBonus") > 0) {
        parts.push(`×${formatExplanationNumber(1 + value("factionDamageBonus"), 2)} damage against ${effect.targetFaction ?? "the selected faction"}`);
    }
    return parts;
}

function summarizeConditionalEffect(
    conditional: NonNullable<ModEffect["conditionalEffects"]>[number],
): string {
    const trigger = conditional.trigger.replace(/([A-Z])/g, " $1").toLowerCase();
    const qualifiers = [
        conditional.durationSeconds > 0 ? `${conditional.durationSeconds}s` : "",
        conditional.requiresAiming ? "while aiming" : "",
        conditional.requiresPrimaryFire ? "Primary Fire only" : "",
        conditional.maxStacks > 1 ? `up to ${conditional.maxStacks} stacks` : "",
        conditional.requiredStatusType ? `requires ${conditional.requiredStatusType} status` : "",
        conditional.requiredTargetStatusType ? `requires ${conditional.requiredTargetStatusType} target status` : "",
    ].filter(Boolean);
    const stats = summarizeEffectStats(conditional.stats);
    const details = stats.length > 0 ? stats.join(", ") : "conditional effect";
    return `${trigger}${qualifiers.length > 0 ? ` (${qualifiers.join(", ")})` : ""}: ${details}`;
}

interface PrecomputedExplainStepScores {
    fullScore: number;
    baseScore: number;
    withoutScores: number[];
    withoutArcaneScore?: number;
}

export async function explainBuildAsync(
    weapon: WeaponEntry,
    chosenMods: ModEntry[],
    chosenRanks: number[],
    goal: OptimizeGoal,
    targetFaction = "",
    buildForAttack?: WeaponAttack | null,
    conditionalState?: ConditionalState,
    targetProfileOverride?: TargetProfileOverride,
    explanationOptions: BuildExplanationOptions = {},
    isCancelled?: () => boolean,
): Promise<BuildReasoning | null> {
    const scoringWeapon = makeWeaponForAttack(weapon, buildForAttack);
    const slotCount = chosenMods.length;
    const fullSlots: (ModEntry | null)[] = [...chosenMods];
    const fullRanks: (number | undefined)[] = chosenMods.map((mod, index) => chosenRanks[index] ?? mod.fusionLimit);
    const { deadlineAtMs, createDeadlineError } = explanationOptions;
    const makeDeadlineError = () => createDeadlineError?.() ?? new Error("Build explanation timed out.");
    const yieldFrame = () =>
        new Promise<void>((resolve, reject) => {
            if (deadlineAtMs !== undefined && Date.now() >= deadlineAtMs) {
                reject(makeDeadlineError());
                return;
            }
            if (typeof requestAnimationFrame !== "function") {
                setTimeout(() => {
                    if (deadlineAtMs !== undefined && Date.now() >= deadlineAtMs) reject(makeDeadlineError());
                    else resolve();
                }, 0);
                return;
            }
            if (deadlineAtMs === undefined) {
                requestAnimationFrame(() => setTimeout(resolve, 0));
                return;
            }
            let settleTimer: ReturnType<typeof setTimeout> | undefined;
            const frame = requestAnimationFrame(() => {
                settleTimer = setTimeout(() => {
                    clearTimeout(deadlineTimer);
                    if (Date.now() >= deadlineAtMs) reject(makeDeadlineError());
                    else resolve();
                }, 0);
            });
            const deadlineTimer = setTimeout(() => {
                if (settleTimer === undefined) {
                    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
                } else {
                    clearTimeout(settleTimer);
                }
                reject(makeDeadlineError());
            }, Math.max(0, deadlineAtMs - Date.now()));
        });
    const scoreSlotsForExplanation = (
        mods: (ModEntry | null)[],
        ranks: (number | undefined)[],
        arcaneEffect: Partial<ModEffect> | null | undefined = explanationOptions.arcaneEffect,
    ) => {
        if (goal === "windowDps") {
            const effects: (ModEffect | null)[] = [
                ...(explanationOptions.baseEffects ?? []),
                ...mods.map((mod, index) =>
                    mod ? (mod.effectsByRank[ranks[index] ?? mod.fusionLimit] ?? mod.effect) : null,
                ),
                ...(arcaneEffect ? [normalizeArcaneEffect(arcaneEffect)] : []),
            ];
            return expectedEncounterScoreForEffects(
                scoringWeapon,
                effects,
                targetFaction,
                targetProfileOverride,
                conditionalState,
                FIXED_WINDOW_DPS_SECONDS,
            ).score;
        }
        return scoreSlots(
            scoringWeapon,
            mods,
            ranks,
            goal,
            targetFaction,
            arcaneEffect,
            explanationOptions.baseEffects ?? [],
            conditionalState,
            targetProfileOverride,
            undefined,
            explanationOptions.meleeStanceCombo,
        );
    };

    await yieldFrame();
    if (isCancelled?.()) return null;
    const fullScore = scoreSlotsForExplanation(fullSlots, fullRanks);

    await yieldFrame();
    if (isCancelled?.()) return null;
    const baseScore = scoreSlotsForExplanation(
        Array(slotCount).fill(null),
        Array(slotCount).fill(undefined),
    );

    const withoutScores: number[] = [];
    for (let index = 0; index < chosenMods.length; index += 1) {
        if (index % 2 === 0) {
            await yieldFrame();
            if (isCancelled?.()) return null;
        }
        const withoutSlots = [...fullSlots];
        const withoutRanks = [...fullRanks];
        withoutSlots[index] = null;
        withoutRanks[index] = undefined;
        withoutScores.push(scoreSlotsForExplanation(withoutSlots, withoutRanks));
    }

    let withoutArcaneScore: number | undefined;
    if (explanationOptions.arcaneEffect) {
        await yieldFrame();
        if (isCancelled?.()) return null;
        withoutArcaneScore = scoreSlotsForExplanation(fullSlots, fullRanks, null);
    }

    await yieldFrame();
    if (isCancelled?.()) return null;
    return explainBuild(
        weapon,
        chosenMods,
        chosenRanks,
        goal,
        targetFaction,
        buildForAttack,
        conditionalState,
        targetProfileOverride,
        explanationOptions,
        { fullScore, baseScore, withoutScores, withoutArcaneScore },
    );
}

export function explainBuild(
    weapon: WeaponEntry,
    chosenMods: ModEntry[],
    chosenRanks: number[],
    goal: OptimizeGoal,
    targetFaction = "",
    buildForAttack?: WeaponAttack | null,
    conditionalState?: ConditionalState,
    targetProfileOverride?: TargetProfileOverride,
    explanationOptions: BuildExplanationOptions = {},
    precomputedStepScores?: PrecomputedExplainStepScores,
): BuildReasoning {
    const scoringWeapon = makeWeaponForAttack(weapon, buildForAttack);
    const slotCount = chosenMods.length;
    const fullSlots: (ModEntry | null)[] = [...chosenMods];
    const fullRanks: (number | undefined)[] = chosenMods.map((mod, index) => chosenRanks[index] ?? mod.fusionLimit);
    const scoreSlotsForExplanation = (
        mods: (ModEntry | null)[],
        ranks: (number | undefined)[],
        arcaneEffect: Partial<ModEffect> | null | undefined = explanationOptions.arcaneEffect,
    ) => {
        if (goal === "windowDps") {
            const effects: (ModEffect | null)[] = [
                ...(explanationOptions.baseEffects ?? []),
                ...mods.map((mod, index) => mod
                    ? mod.effectsByRank[ranks[index] ?? mod.fusionLimit] ?? mod.effect
                    : null),
                ...(arcaneEffect ? [normalizeArcaneEffect(arcaneEffect)] : []),
            ];
            return expectedEncounterScoreForEffects(
                scoringWeapon,
                effects,
                targetFaction,
                targetProfileOverride,
                conditionalState,
                FIXED_WINDOW_DPS_SECONDS,
            ).score;
        }
        return scoreSlots(
            scoringWeapon,
            mods,
            ranks,
            goal,
            targetFaction,
            arcaneEffect,
            explanationOptions.baseEffects ?? [],
            conditionalState,
            targetProfileOverride,
            undefined,
            explanationOptions.meleeStanceCombo,
        );
    };
    const fullScore = precomputedStepScores
        ? precomputedStepScores.fullScore
        : scoreSlotsForExplanation(fullSlots, fullRanks);
    const baseScore = precomputedStepScores
        ? precomputedStepScores.baseScore
        : scoreSlotsForExplanation(
              Array(slotCount).fill(null),
              Array(slotCount).fill(undefined),
          );
    const targetAssumptions = getTargetProfileAssumptions(targetFaction, targetProfileOverride);
    const statsConditionalState = goal === "meleeDps"
        ? { mode: "initial" as const }
        : goal === "burst"
            ? conditionalState
            : withoutBurstOnlyConditionalAssumptions(conditionalState);
    const statsOptions = {
        statusImmuneTypes: targetAssumptions.statusImmuneTypes,
        statusStackCaps: targetAssumptions.statusStackCaps,
        hitLocation: {
            headshotRate: targetAssumptions.headshotHitRate,
            headshotMultiplier: targetAssumptions.headshotMultiplier,
            criticalHeadshotMultiplier: targetAssumptions.criticalHeadshotMultiplier,
            headIsWeakPoint: targetAssumptions.headIsWeakPoint,
        } satisfies HitLocationDamageProfile,
        isEximusTarget: targetAssumptions.isEximusTarget,
        targetHasOverguard: targetAssumptions.overguard > 0,
        conditionalState: statsConditionalState,
        includeDoTTickDetails: false,
    };
    const fixedEffects = explanationOptions.baseEffects ?? [];
    const baselineStats = calculateBuild(scoringWeapon, fixedEffects, targetFaction, statsOptions).modded;
    const selectedEffects = [
        ...fixedEffects,
        ...chosenMods.map((mod, index) => mod.effectsByRank[fullRanks[index] ?? mod.fusionLimit] ?? mod.effect),
        ...(explanationOptions.arcaneEffect ? [normalizeArcaneEffect(explanationOptions.arcaneEffect)] : []),
    ];
    const selectedStats = calculateBuild(scoringWeapon, selectedEffects, targetFaction, statsOptions).modded;
    const changed = (before: number, after: number) => Math.abs(before - after) > 1e-9;
    const buildHighlights: string[] = [];
    const selectedSwipeModIndex = chosenMods.findIndex((mod) => mod.path === SWIPE_MOD_PATH);
    const selectedSwipeEffect = selectedSwipeModIndex >= 0
        ? chosenMods[selectedSwipeModIndex]?.effectsByRank[fullRanks[selectedSwipeModIndex] ?? 0]
        : undefined;
    const configuredSwipeTargets = scoringWeapon.tags.includes("KAVAT_WEAPON")
        ? normalizeSwipeTargetCount(targetProfileOverride?.nearbySwipeTargetCount)
        : 0;
    const selectedSwipeTargetCap = Math.max(0, Math.floor(selectedSwipeEffect?.swipeAdditionalEnemyCount ?? 0));
    const modeledSwipeTargets = Math.min(configuredSwipeTargets, selectedSwipeTargetCap);
    const swipeGroupScoreActive = selectedSwipeEffect !== undefined && modeledSwipeTargets > 0 &&
        (goal === "burst" || goal === "scaling");
    if (selectedSwipeEffect) {
        if (swipeGroupScoreActive) {
            const groupEquivalent = 1 + swipeAdditionalTargetDamageFactor(modeledSwipeTargets);
            const rangeBonus = Math.max(0, selectedSwipeEffect.swipeAttackRangeBonusMeters ?? 0);
            buildHighlights.push(
                `Swipe group estimate includes ${modeledSwipeTargets} additional same-profile target${modeledSwipeTargets === 1 ? "" : "s"} per strike (entered ${configuredSwipeTargets}; rank cap ${selectedSwipeTargetCap}) and uses 0.8 follow-through for each successive target, about ${formatExplanationNumber(groupEquivalent, 2)} primary-target equivalents in total. The entered count assumes targets are within Swipe's +${formatExplanationNumber(rangeBonus)}m reach; spacing, target selection, and companion movement are not simulated. This affects Burst/Scaling optimizer scores only; single-target stats, finite TTK, and 5s Avg DPS do not include it. Wiki: https://wiki.warframe.com/w/Swipe and https://wiki.warframe.com/w/Blocking#Follow_Through`,
            );
        } else {
            buildHighlights.push(
                "Swipe adds rank-based Kavat Claw range and multi-target hits, but this objective has no supported Swipe group score. Auto Optimize excludes Swipe here; finite TTK and 5s Avg DPS remain single-target.",
            );
        }
    }
    const selectedVulcanBlitzModIndex = chosenMods.findIndex((mod) => mod.path === VULCAN_BLITZ_MOD_PATH);
    const selectedVulcanBlitzEffect = selectedVulcanBlitzModIndex >= 0
        ? chosenMods[selectedVulcanBlitzModIndex]?.effectsByRank[fullRanks[selectedVulcanBlitzModIndex] ?? 0]
        : undefined;
    const configuredVulcanBlitzNeighbors = scoringWeapon.name === "Jat Kittag"
        ? normalizeVulcanBlitzEnemyCount(targetProfileOverride?.nearbyVulcanBlitzEnemyCount)
        : 0;
    const configuredVulcanBlitzDistance = normalizeVulcanBlitzAverageDistanceMeters(
        targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters,
    );
    const vulcanBlitzContext = {
        selectedWeaponName: scoringWeapon.name,
        selectedAttackName: scoringWeapon.selectedAttackName,
        selectedAttackIsAreaDamage: scoringWeapon.selectedAttackIsAreaDamage,
        selectedGoal: goal,
        targetHasOverguard: targetAssumptions.overguard > 0,
        targetHasShields: targetAssumptions.shields > 0,
        selectedVulcanBlitzEnemyCount: configuredVulcanBlitzNeighbors,
        selectedVulcanBlitzAverageDistanceMeters: configuredVulcanBlitzDistance,
    };
    const vulcanBlitzGroupScoreActive = selectedVulcanBlitzEffect !== undefined &&
        isVulcanBlitzBurstContextSupported(selectedVulcanBlitzEffect, vulcanBlitzContext);
    if (selectedVulcanBlitzEffect) {
        if (vulcanBlitzGroupScoreActive) {
            const radius = Math.max(0, selectedVulcanBlitzEffect.vulcanBlitzRadiusMeters ?? 0);
            const falloff = radius > 0 ? Math.max(0, 1 - configuredVulcanBlitzDistance / radius) : 0;
            buildHighlights.push(
                `Vulcan Blitz Burst group estimate treats each scored Normal Attack event as a fresh same-profile health-only primary target that the expected direct hit kills. It adds one flat ${formatExplanationNumber(selectedVulcanBlitzEffect.vulcanBlitzBlastDamage ?? 0, 0)} Blast plus ${formatExplanationPercent(selectedVulcanBlitzEffect.vulcanBlitzMaxHealthPercent ?? 0)} of that target's starting Health as a Max Health proxy to ${configuredVulcanBlitzNeighbors} neighbors at a mean ${configuredVulcanBlitzDistance.toFixed(1)}m distance (${formatExplanationPercent(falloff)} falloff within the selected ${formatExplanationNumber(radius, 1)}m rank radius). Same-profile defenses and line of sight are assumed; Shields/Overguard and Shield Gate are not sequenced, neighbor depletion and explosion kills do not chain, stealth's 8× bonus is excluded, and Scaling/finite TTK/5s Avg DPS remain single-target. Wiki: https://wiki.warframe.com/w/Vulcan_Blitz`,
            );
        } else {
            buildHighlights.push(
                "Vulcan Blitz contributes only to Jat Kittag Normal Attack Burst with at least one same-profile neighbor inside the selected rank radius. The estimate requires an expected direct one-hit kill, assumes line of sight and starting Health as Max Health, and excludes recursive explosion kills and stealth's 8× bonus. Auto Optimize skips the mod outside this snapshot; Scaling, finite TTK, and 5s Avg DPS remain single-target.",
            );
        }
    }
    const selectedAcidShellsModIndex = chosenMods.findIndex((mod) => mod.path === ACID_SHELLS_MOD_PATH);
    const selectedAcidShellsEffect = selectedAcidShellsModIndex >= 0
        ? chosenMods[selectedAcidShellsModIndex]?.effectsByRank[fullRanks[selectedAcidShellsModIndex] ?? 0]
        : undefined;
    const configuredAcidShellsNeighbors = scoringWeapon.name === "Sobek" || scoringWeapon.name === "Kuva Sobek"
        ? normalizeAcidShellsEnemyCount(targetProfileOverride?.nearbyAcidShellsEnemyCount)
        : 0;
    const configuredAcidShellsDistance = normalizeAcidShellsAverageDistanceMeters(
        targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters,
    );
    const acidShellsContext = {
        selectedWeaponName: scoringWeapon.name,
        selectedAttackName: scoringWeapon.selectedAttackName,
        selectedAttackIsAreaDamage: scoringWeapon.selectedAttackIsAreaDamage,
        selectedGoal: goal,
        targetHasOverguard: targetAssumptions.overguard > 0,
        targetHasShields: targetAssumptions.shields > 0,
        selectedAcidShellsEnemyCount: configuredAcidShellsNeighbors,
        selectedAcidShellsAverageDistanceMeters: configuredAcidShellsDistance,
    };
    const acidShellsGroupScoreActive = selectedAcidShellsEffect !== undefined &&
        isAcidShellsBurstContextSupported(selectedAcidShellsEffect, acidShellsContext);
    if (selectedAcidShellsEffect) {
        if (acidShellsGroupScoreActive) {
            const radius = Math.max(0, selectedAcidShellsEffect.acidShellsRadiusMeters ?? 0);
            const falloff = radius > 0 ? Math.max(0, 1 - configuredAcidShellsDistance / radius) : 0;
            const maxHealthBasis = Number.isFinite(targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath)
                ? Math.max(0, targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath ?? 0)
                : targetAssumptions.health;
            buildHighlights.push(
                `Acid Shells Burst group estimate requires each scored Sobek Normal Attack event to kill a fresh same-profile health-only primary with its expected direct hit. It scores one ${formatExplanationNumber(selectedAcidShellsEffect.acidShellsCorrosiveDamage ?? 0, 0)} Corrosive hit plus ${formatExplanationPercent(selectedAcidShellsEffect.acidShellsMaxHealthPercent ?? 0)} of ${formatExplanationNumber(maxHealthBasis, 0)} pre-Steel-Path Max Health as Blast against ${configuredAcidShellsNeighbors} same-profile neighbors at a mean ${configuredAcidShellsDistance.toFixed(1)}m (${formatExplanationPercent(falloff)} falloff within the selected ${formatExplanationNumber(radius, 1)}m rank radius). ${targetProfileOverride?.isSteelPathTarget ? "Steel Path Max Health is divided by 2.5 before applying the rank percentage." : "Starting target Health is the Max Health proxy."} Line of sight is assumed; the explosion cannot crit or apply status, and neighbor depletion/chained deaths are excluded. Shields/Overguard, Scaling, finite TTK, and 5s Avg DPS remain outside this snapshot. Wiki: https://wiki.warframe.com/w/Acid_Shells`,
            );
        } else {
            buildHighlights.push(
                "Acid Shells is modeled only for Sobek/Kuva Sobek Normal Attack Burst with entered same-profile neighbors inside the rank radius and an expected direct one-hit kill against a health-only primary. The on-death explosion uses linear falloff and assumed line of sight, has no crit/status, and does not chain; Auto Optimize skips the mod outside this snapshot. Scaling, finite TTK, and 5s Avg DPS remain single-target.",
            );
        }
    }
    const selectedThermomagneticShellsModIndex = chosenMods.findIndex((mod) => mod.path === THERMAGNETIC_SHELLS_MOD_PATH);
    const selectedThermomagneticShellsEffect = selectedThermomagneticShellsModIndex >= 0
        ? chosenMods[selectedThermomagneticShellsModIndex]?.effectsByRank[fullRanks[selectedThermomagneticShellsModIndex] ?? 0]
        : undefined;
    const isDetronProfile = ["Detron", "Mara Detron", "Tenet Detron"].includes(scoringWeapon.name);
    const configuredThermomagneticShellsNeighbors = isDetronProfile
        ? normalizeThermomagneticShellsEnemyCount(targetProfileOverride?.nearbyThermomagneticShellsEnemyCount)
        : 0;
    const configuredThermomagneticShellsDistance = normalizeThermomagneticShellsAverageDistanceMeters(
        targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters,
    );
    const thermomagneticShellsContext = {
        selectedWeaponName: scoringWeapon.name,
        selectedAttackName: scoringWeapon.selectedAttackName,
        selectedAttackIsAreaDamage: scoringWeapon.selectedAttackIsAreaDamage,
        selectedGoal: goal,
        targetHasOverguard: targetAssumptions.overguard > 0,
        targetHasShields: targetAssumptions.shields > 0,
        selectedThermomagneticShellsEnemyCount: configuredThermomagneticShellsNeighbors,
        selectedThermomagneticShellsAverageDistanceMeters: configuredThermomagneticShellsDistance,
    };
    const thermomagneticShellsGroupScoreActive = selectedThermomagneticShellsEffect !== undefined &&
        isThermomagneticShellsBurstContextSupported(selectedThermomagneticShellsEffect, thermomagneticShellsContext);
    if (selectedThermomagneticShellsEffect) {
        if (thermomagneticShellsGroupScoreActive) {
            const radius = Math.max(0, selectedThermomagneticShellsEffect.thermomagneticShellsRadiusMeters ?? 0);
            const falloff = radius > 0 ? Math.max(0, 1 - configuredThermomagneticShellsDistance / radius) : 0;
            const maxHealthBasis = Number.isFinite(targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath)
                ? Math.max(0, targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath ?? 0)
                : targetAssumptions.health / (targetProfileOverride?.isSteelPathTarget === true ? 2.5 : 1);
            buildHighlights.push(
                `Thermagnetic Shells Burst group estimate assumes each scored Detron Normal Attack event kills a fresh same-profile health-only primary. It adds ${formatExplanationNumber(selectedThermomagneticShellsEffect.thermomagneticShellsMagneticDamage ?? 0, 0)} Magnetic plus ${formatExplanationPercent(selectedThermomagneticShellsEffect.thermomagneticShellsMaxHealthPercent ?? 0)} of ${formatExplanationNumber(maxHealthBasis, 0)} pre-Steel-Path Max Health as Blast to ${configuredThermomagneticShellsNeighbors} same-profile neighbors at a mean ${configuredThermomagneticShellsDistance.toFixed(1)}m (${formatExplanationPercent(falloff)} falloff within the selected ${formatExplanationNumber(radius, 1)}m rank radius). Steel Path Health is divided by 2.5 when active; line of sight and same-profile defenses are assumed. Neighbor depletion/chained kills are excluded; Shields/Overguard, Scaling, finite TTK, and 5s Avg DPS remain outside this snapshot. Wiki: https://wiki.warframe.com/w/Thermagnetic_Shells`,
            );
        } else {
            buildHighlights.push(
                "Thermagnetic Shells is modeled only for Detron-family Normal Attack Burst with entered same-profile neighbors inside the selected rank radius and an expected direct one-hit kill against a health-only primary. The on-death explosion uses linear falloff and assumed line of sight; neighbor depletion/chained deaths are excluded. Auto Optimize skips the mod outside this snapshot; Shields/Overguard, Scaling, finite TTK, and 5s Avg DPS remain unscored.",
            );
        }
    }
    const selectedCombustionBeamModIndex = chosenMods.findIndex((mod) => mod.path === COMBUSTION_BEAM_MOD_PATH);
    const selectedCombustionBeamEffect = selectedCombustionBeamModIndex >= 0
        ? chosenMods[selectedCombustionBeamModIndex]?.effectsByRank[fullRanks[selectedCombustionBeamModIndex] ?? 0]
        : undefined;
    const configuredCombustionBeamNeighbors = scoringWeapon.tags.includes("BEAM")
        ? normalizeCombustionBeamEnemyCount(targetProfileOverride?.nearbyCombustionBeamEnemyCount)
        : 0;
    const configuredCombustionBeamDistance = normalizeCombustionBeamAverageDistanceMeters(
        targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters,
    );
    const combustionBeamContext = {
        selectedWeaponHasBeamCompatibility: scoringWeapon.tags.includes("BEAM"),
        selectedAttackName: scoringWeapon.selectedAttackName,
        selectedAttackIsAreaDamage: scoringWeapon.selectedAttackIsAreaDamage,
        selectedGoal: goal,
        targetHasOverguard: targetAssumptions.overguard > 0,
        targetHasShields: targetAssumptions.shields > 0,
        selectedCombustionBeamEnemyCount: configuredCombustionBeamNeighbors,
        selectedCombustionBeamAverageDistanceMeters: configuredCombustionBeamDistance,
    };
    const combustionBeamGroupScoreActive = selectedCombustionBeamEffect !== undefined &&
        isCombustionBeamBurstContextSupported(selectedCombustionBeamEffect, combustionBeamContext);
    if (selectedCombustionBeamEffect) {
        if (combustionBeamGroupScoreActive) {
            const radius = Math.max(0, selectedCombustionBeamEffect.combustionBeamRadiusMeters ?? 0);
            const falloff = radius > 0 ? Math.max(0, 1 - configuredCombustionBeamDistance / radius) : 0;
            buildHighlights.push(
                `Combustion Beam Burst group estimate treats each scored Normal Attack event as a fresh same-profile health-only primary killed by the expected direct hit, then scores ${formatExplanationNumber(selectedCombustionBeamEffect.combustionBeamBlastDamage ?? 0, 0)} Blast against ${configuredCombustionBeamNeighbors} same-profile neighbors at a mean ${configuredCombustionBeamDistance.toFixed(1)}m (${formatExplanationPercent(falloff)} falloff within the selected ${formatExplanationNumber(radius, 1)}m rank radius). Intermediate rank radii are evenly interpolated between the Wiki's 3m R0 and 18m R5 endpoints. It applies the selected faction bonus only, assumes line of sight, and treats the sourced short death delay as immediate. The explosion has no crit/status; neighbor depletion and recursive kills are excluded. Shields/Overguard, Scaling, finite TTK, and 5s Avg DPS remain outside this snapshot. Wiki: https://wiki.warframe.com/w/Combustion_Beam`,
            );
        } else {
            buildHighlights.push(
                "Combustion Beam is scored only for a primary Beam Normal Attack Burst against a health-only target with entered same-profile neighbors inside the selected rank radius. The expected direct hit must kill a fresh primary; its separate Blast uses linear falloff, faction bonus only, and assumed line of sight. Intermediate rank radii are evenly interpolated between the Wiki's 3m R0 and 18m R5 endpoints. The short death delay is treated as immediate; neighbor depletion and recursive kills are excluded. Auto Optimize skips the mod outside this snapshot; Scaling, finite TTK, and 5s Avg DPS remain single-target.",
            );
        }
    }
    if (goal === "tennokaiDps") {
        const attackPair = findSupportedTennokaiAttackPair(scoringWeapon);
        if (attackPair) {
            const regularHits = Math.max(1, Math.min(20, Math.floor(
                conditionalState?.tennokaiRegularHitsBetweenHeavy ?? 4,
            )));
            const heavyName = scoringWeapon.attacks[attackPair.heavyAttackIndex]?.name ?? "Heavy Attack";
            buildHighlights.push(
                `Tennokai Cycle DPS scores ${regularHits} Normal Attack hit(s) before each ${heavyName} over the expected opportunity/combo timeline. It applies direct hits and melee Slash Bleed ticks to the current target pools, stops old ticks on death, then repeats an identical target. Other status effects, nearby targets, melee-range checks, and numeric Heavy Attack wind-up are excluded.`,
            );
        }
    }
    if (goal === "vileDischargeDps") {
        const maximumCharge = selectedEffects.reduce(
            (maximum, effect) => Math.max(maximum, effect?.vileDischargeMaximumDamage ?? 0),
            0,
        );
        if (maximumCharge > 0) {
            buildHighlights.push(
                `Vile Discharge Cycle DPS models four Embolist Normal Attack charge/release cycles at the selected ${maximumCharge.toLocaleString()} charge cap. The model releases when the cap is reached, waits through magazine reloads and the sourced 1/2.5s Alt-Fire action lock, and resolves primary hits plus expected timed DoT ticks against repeated identical targets. Each release adds a 10 Impact contact hit and a separate Toxin explosion with the current target centered; configured 0–3m and 3–6m neighbors receive area-uniform average falloff estimates (the Wiki only specifies approximately 80% falloff at 6m). Direct Alt-Fire crit/status are excluded. Stored charge uses a deterministic raw-damage estimate capped against remaining target pools before enemy defenses; status rolls and overkill are mean-field assumptions.`
            );
        }
    }
    if (selectedStats.sentientIncisionDamageType && selectedStats.sentientIncisionDamageBonus > 0) {
        buildHighlights.push(
            `Sentient Incision adds ${formatExplanationPercent(selectedStats.sentientIncisionDamageBonus)} isolated ${selectedStats.sentientIncisionDamageType[0].toUpperCase()}${selectedStats.sentientIncisionDamageType.slice(1)} damage for the selected target. The bonus is added after elemental combination and does not scale the matching DoT seed. ${targetAssumptions.overguard > 0 ? "Because this target starts with Overguard, Burst uses its Corrosive snapshot; finite TTK, sustained, and fixed-window scoring are unavailable because the element changes when Overguard breaks." : "The target has no initial Overguard, so this selected faction element remains fixed during the modeled encounter."}`,
        );
    }
    const headWeakPointHitShare = selectedStats.hitLocation.canHeadshot === false
        ? 0
        : selectedStats.hitLocation.headshotRate ?? 0;
    if (selectedStats.hitLocation.headIsWeakPoint && headWeakPointHitShare > 0 &&
        (selectedStats.hitLocation.weakPointDamageBonus !== 0 || selectedStats.hitLocation.weakPointCritChanceBonus !== 0)) {
        buildHighlights.push(`Weak-point bonuses apply to the selected head at the configured ${(headWeakPointHitShare * 100).toFixed(1)}% hit share. Direct hits add 1.5× the Weak-point Damage bonus to the head multiplier; DoT seeds use the Wiki multiplier × (1 + bonus) rule, and Weak-point Critical Chance applies on those hits. Non-head weakpoints and critical-tier promotion are not modeled.`);
    }
    const primaryFireWeakPointConditional = selectedEffects
        .flatMap((effect) => effect?.conditionalEffects ?? [])
        .find((conditional) => conditional.trigger === "onWeakPointHit" && conditional.requiresPrimaryFire === true);
    if (primaryFireWeakPointConditional) {
        const conditionalMode = conditionalState?.mode ?? DEFAULT_CONDITIONAL_STATE.mode;
        const isAltFire = /\balt[- ]?fire\b/i.test(scoringWeapon.selectedAttackName ?? "");
        const maxStacks = Math.max(1, primaryFireWeakPointConditional.maxStacks ?? 1);
        if (conditionalMode === "initial") {
            buildHighlights.push("The initial state starts with no Pain Points stacks; this score does not assume a weak-point hit history.");
        } else if (conditionalMode === "fullyStacked" || conditionalMode === "custom") {
            const assumedStacks = conditionalMode === "fullyStacked"
                ? maxStacks
                : Math.max(0, Math.min(maxStacks, conditionalState?.externalStacks ?? 0));
            const stateLabel = conditionalMode === "fullyStacked" ? "fully stacked" : "custom";
            buildHighlights.push(`The ${stateLabel} scenario assumes ${assumedStacks} Pain Points stack${assumedStacks === 1 ? "" : "s"} without replaying weak-point hits. Primary Fire is the live trigger; this selected state supplies the stacks as a scenario override, including on Alt-Fire. Area coverage is not scored.`);
        } else if (isAltFire) {
            buildHighlights.push("Pain Points' Primary Fire weak-point trigger is inactive for this Alt-Fire attack row.");
        } else if (!selectedStats.hitLocation.headIsWeakPoint || headWeakPointHitShare <= 0) {
            buildHighlights.push("Pain Points has no modeled activations because the selected target and configured head-hit share produce no weak-point hits.");
        } else {
            buildHighlights.push(`Pain Points uses a steady-state single-target estimate from the configured head-hit share, attack rate, and projectile count. Qualifying projectile hits are treated as independent arrivals; the active count is capped at ${maxStacks} over the preceding ${primaryFireWeakPointConditional.durationSeconds} seconds, and all stacks expire ${primaryFireWeakPointConditional.durationSeconds} seconds after the latest hit. Only Primary Fire qualifies; area coverage is not scored.`);
        }
    }
    if (changed(baselineStats.critChance, selectedStats.critChance) ||
        changed(baselineStats.critMultiplier, selectedStats.critMultiplier)) {
        buildHighlights.push(`Critical stats for this attack: Critical Chance ${formatExplanationPercent(selectedStats.critChance)} (configured baseline ${formatExplanationPercent(baselineStats.critChance)}); Critical Damage ${formatExplanationNumber(selectedStats.critMultiplier)}× (configured baseline ${formatExplanationNumber(baselineStats.critMultiplier)}×).`);
    }
    if (selectedStats.strainInfectionCritDamageBonus > 0) {
        buildHighlights.push(`Strain Infection Burst scoring assumes ${selectedStats.strainInfectionCystsAtImpact} active cysts at impact and adds ${formatExplanationPercent(selectedStats.strainInfectionCritDamageBonus)} Critical Damage. The selected count stays static within that calculation; cyst growth, erosion timing, and average uptime are not modeled. Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude this assumption.`);
    }
    if (selectedStats.strainFeverDamageBonus > 0) {
        buildHighlights.push(`Strain Fever Burst scoring for Helminth Claws assumes ${selectedStats.strainInfectionCystsAtImpact} active cysts at impact and adds ${formatExplanationPercent(selectedStats.strainFeverDamageBonus)} additive Damage. The selected count stays static within that calculation; cyst growth, eruption timing, and average uptime are not modeled. Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude this assumption. The Wiki's +240% note conflicts with its per-rank values and the Update 37 correction; the planner follows the rank values.`);
    }
    if (selectedStats.dreadfulKillshotBonus > 0) {
        buildHighlights.push(`Basmu's Dreadful Killshot Burst score assumes ${formatExplanationNumber(selectedStats.dreadfulKillshotCurrentHealth, 0)} current Warframe Health and adds ${formatExplanationPercent(selectedStats.dreadfulKillshotBonus)} each to additive weapon Damage and Status Chance after rounding down to 20% increments (360% cap). Current Health is held static; health buffs and damage taken are not simulated. The assumption applies only to Burst scoring and Burst Auto Optimize; Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude it.`);
    }
    if (selectedStats.necrophagicVigorBonus > 0) {
        buildHighlights.push(`Hema's Necrophagic Vigor Burst score assumes ${formatExplanationNumber(selectedStats.necrophagicVigorHealthDrained, 0)} Health drained by the prior reload and adds ${formatExplanationPercent(selectedStats.necrophagicVigorBonus)} to both Critical Chance and Critical Damage. This assumes solo/host play because the Wiki reports a non-host client bug. Magazine refill and subsequent Health changes are not simulated; the snapshot applies only to Burst scoring and Burst Auto Optimize. Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude it.`);
    }
    if (selectedStats.deadlyManeuversHeadshotCritChanceBonus > 0) {
        const shots = selectedStats.deadlyManeuversShotsRemaining;
        buildHighlights.push(`Deadly Maneuvers Burst scoring assumes ${shots} buffed shot${shots === 1 ? "" : "s"} remain after a dodge. Its rank-listed +${formatExplanationPercent(selectedStats.deadlyManeuversHeadshotCritChanceBonus)} headshot Critical Chance is applied multiplicatively after other bonuses (×${formatExplanationNumber(1 + selectedStats.deadlyManeuversHeadshotCritChanceBonus, 0)} on each buffed headshot), and the score averages that state across the next two shots. The configured headshot share controls how often those shots use the bonus. Dodge timing and shot history are not simulated; Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude this snapshot.`);
    }
    if (selectedStats.criticalPrecisionCritChanceBonus > 0) {
        buildHighlights.push(`Critical Precision Burst scoring assumes ${selectedStats.criticalPrecisionHeadshotProjectiles} prior headshot projectiles. The selected rank adds ${formatExplanationPercent(selectedStats.criticalPrecisionCritChanceBonus)} to base Critical Chance, additively with similar mods and capped at +500%. Missed-burst decay and shot history are not simulated; non-Burst scoring objectives exclude this snapshot.`);
    }
    if (selectedStats.unseenDreadCritDamageBonus > 0) {
        buildHighlights.push(`Unseen Dread Burst scoring assumes Dread is invisible and adds ${formatExplanationPercent(selectedStats.unseenDreadCritDamageBonus)} Critical Damage. The bonus can come from any invisibility source, but the augment's three-enemy trigger and five-second duration/history are not simulated. Area coverage, Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude this snapshot.`);
    }
    if (selectedStats.criticalMutationBonus > 0) {
        buildHighlights.push(`Critical Mutation Burst scoring assumes ${selectedStats.criticalMutationPriorKills} prior kill${selectedStats.criticalMutationPriorKills === 1 ? "" : "s"}. The selected rank adds ${formatExplanationPercent(selectedStats.criticalMutationBonus)} to base Critical Chance and Critical Damage, capped at +300% for each. Stack changes, including grenade-hit reduction, are not simulated; reload grenade rows, finite TTK, 5s Avg DPS, and non-Burst objectives exclude this snapshot.`);
    }
    if (selectedStats.battacorAltFireChargeCount > 0) {
        buildHighlights.push(`Battacor Alt-Fire Burst scoring assumes ${selectedStats.battacorAltFireChargeCount} of 3 charges at impact, multiplying damage by ×${formatExplanationNumber(selectedStats.battacorAltFireChargeMultiplier, 0)}. ${selectedStats.sentientBarrageEquipped ? "Sentient Barrage suppresses the contact explosion." : "The bounded direct single-target sequence includes one same-target contact explosion, which is not Multishot-scaled."} Primary-fire kill/refill history, Punch Through, multi-target coverage, finite TTK, sustained DPS, and fixed-window scoring are not modeled.`);
    }
    if (selectedStats.sentientBarrageCritChanceAndDamageBonus > 0) {
        buildHighlights.push(`Sentient Barrage is assumed ready for this next discharge after its full-charge activation. Its selected rank adds ${formatExplanationPercent(selectedStats.sentientBarrageCritChanceAndDamageBonus)} to base Critical Chance and Critical Damage. The readiness snapshot is editable; charge/refill history and infinite Body Punch Through are not simulated.`);
    }
    if (changed(baselineStats.statusChance, selectedStats.statusChance)) {
        buildHighlights.push(`Status Chance for this attack: ${formatExplanationPercent(selectedStats.statusChance)} (configured baseline ${formatExplanationPercent(baselineStats.statusChance)}).`);
    }
    if (selectedStats.fluxOverdriveOscillatingStatusChanceBonus > 0) {
        buildHighlights.push(`Flux Overdrive's fixed additive Status Chance bonus for the selected rank remains active. This Burst snapshot adds ${formatExplanationPercent(selectedStats.fluxOverdriveOscillatingStatusChanceBonus)} multiplicatively to resulting Status Chance for this direct hit. The Wiki's short max-rank description says +150% to +250%, which conflicts with its detailed rank table/notes; this score follows the detailed table/notes. Beam firing history and the average oscillation over finite TTK, sustained DPS, and fixed-window DPS are not modeled; those objectives exclude the snapshot.`);
    }
    if (changed(baselineStats.multishot, selectedStats.multishot)) {
        buildHighlights.push(`Expected projectiles per trigger: ${formatExplanationNumber(selectedStats.multishot, 2)} (configured baseline ${formatExplanationNumber(baselineStats.multishot, 2)}).`);
    }
    if (changed(baselineStats.fireRate, selectedStats.fireRate)) {
        const rateLabel = scoringWeapon.category === "Melee" || scoringWeapon.category === "Arch-Melee" ? "Melee attacks per second" : "Fire Rate";
        buildHighlights.push(`${rateLabel}: ${formatExplanationNumber(selectedStats.fireRate, 2)} (configured baseline ${formatExplanationNumber(baselineStats.fireRate, 2)}).`);
    }
    if (changed(baselineStats.directDamagePerStatusBonus, selectedStats.directDamagePerStatusBonus)) {
        buildHighlights.push(`Direct weapon damage gains ${formatExplanationPercent(selectedStats.directDamagePerStatusBonus)} per distinct active Status Effect type on the target; the realized bonus depends on which statuses are active.`);
    }
    if (changed(baselineStats.conditionOverloadDamagePerStatusBonus, selectedStats.conditionOverloadDamagePerStatusBonus)) {
        buildHighlights.push(`Melee Damage gains ${formatExplanationPercent(selectedStats.conditionOverloadDamagePerStatusBonus)} per distinct active Status Effect type on the target; this does not assume every status type is present.`);
    }
    if (changed(baselineStats.factionDamageBonus, selectedStats.factionDamageBonus)) {
        buildHighlights.push(`Damage bonus against ${targetFaction || "the selected faction"}: ${formatExplanationPercent(selectedStats.factionDamageBonus)} (configured baseline ${formatExplanationPercent(baselineStats.factionDamageBonus)}).`);
    }
    if (changed(baselineStats.dotDps, selectedStats.dotDps)) {
        buildHighlights.push(`Modeled steady-state Status Effect damage: ${formatExplanationNumber(selectedStats.dotDps, 1)} damage/s (configured baseline ${formatExplanationNumber(baselineStats.dotDps, 1)} damage/s). This is the planner's expected DoT estimate, not a random combat result.`);
    }

    const steps: BuildReasoningStep[] = chosenMods.map((mod, index) => {
        const withoutSlots = [...fullSlots];
        const withoutRanks = [...fullRanks];
        withoutSlots[index] = null;
        withoutRanks[index] = undefined;
        const scoreWithout =
            precomputedStepScores && index < precomputedStepScores.withoutScores.length
                ? precomputedStepScores.withoutScores[index]!
                : scoreSlotsForExplanation(withoutSlots, withoutRanks);
        const delta = fullScore - scoreWithout;
        const pctGain = scoreWithout > 0 ? (delta / scoreWithout) * 100 : null;
        const requiredForObjective = goal === "vileDischargeDps" &&
            mod.path === VILE_DISCHARGE_MOD_PATH && fullScore > 0 && scoreWithout <= 0;
        const rank = chosenRanks[index] ?? mod.fusionLimit;
        const e    = mod.effectsByRank[rank] ?? mod.effect;
        const parts = summarizeEffectStats(e);
        for (const conditional of e.conditionalEffects ?? []) {
            parts.push(summarizeConditionalEffect(conditional));
        }
        const unmodeledLines = getUnmodeledDamageEffectLines(mod, rank, {
            headIsWeakPoint: targetAssumptions.headIsWeakPoint,
            selectedAttackName: weapon.selectedAttackName,
            selectedAttackTrigger: weapon.trigger,
            selectedAttackIsAreaDamage: weapon.selectedAttackIsAreaDamage,
            targetFaction,
            targetHasOverguard: targetAssumptions.overguard > 0,
            targetHasShields: targetAssumptions.shields > 0,
            selectedAttackUsesSlamDamageBonus: weapon.selectedAttackUsesSlamDamageBonus === true,
            selectedWeaponName: weapon.name,
            selectedAttackHeadshotRate: targetAssumptions.headshotHitRate,
            deadlyManeuversShotsRemaining: normalizeDeadlyManeuversShotsRemaining(conditionalState?.deadlyManeuversShotsRemaining),
            criticalPrecisionHeadshotProjectiles: normalizeCriticalPrecisionHeadshotProjectiles(
                conditionalState?.criticalPrecisionHeadshotProjectiles,
            ),
            unseenDreadInvisibilityActive: conditionalState?.unseenDreadInvisibilityActive === true,
            criticalMutationPriorKills: normalizeCriticalMutationPriorKills(conditionalState?.criticalMutationPriorKills),
            necrophagicVigorHealthDrained: normalizeNecrophagicVigorHealthDrained(conditionalState?.necrophagicVigorHealthDrained),
            targetHasLiftedStatus: normalizeExternalStatusTypes(conditionalState?.externalStatusTypes).includes("lifted"),
            strainInfectionCystsAtImpact: conditionalState?.strainInfectionCystsAtImpact,
            selectedTennokaiBlockedHitsBetweenHeavy: conditionalState?.tennokaiBlockedHitsBetweenHeavy ?? 0,
            selectedVulcanBlitzEnemyCount: weapon.name === "Jat Kittag"
                ? normalizeVulcanBlitzEnemyCount(targetProfileOverride?.nearbyVulcanBlitzEnemyCount)
                : 0,
            selectedVulcanBlitzAverageDistanceMeters: weapon.name === "Jat Kittag"
                ? normalizeVulcanBlitzAverageDistanceMeters(targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters)
                : 0,
            selectedAcidShellsEnemyCount: weapon.name === "Sobek" || weapon.name === "Kuva Sobek"
                ? normalizeAcidShellsEnemyCount(targetProfileOverride?.nearbyAcidShellsEnemyCount)
                : 0,
            selectedAcidShellsAverageDistanceMeters: weapon.name === "Sobek" || weapon.name === "Kuva Sobek"
                ? normalizeAcidShellsAverageDistanceMeters(targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters)
                : 0,
            selectedThermomagneticShellsEnemyCount: ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name)
                ? normalizeThermomagneticShellsEnemyCount(targetProfileOverride?.nearbyThermomagneticShellsEnemyCount)
                : 0,
            selectedThermomagneticShellsAverageDistanceMeters: ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name)
                ? normalizeThermomagneticShellsAverageDistanceMeters(targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters)
                : 0,
            selectedTargetIsSteelPath: targetProfileOverride?.isSteelPathTarget === true,
            selectedSwipeTargetCount: weapon.tags.includes("KAVAT_WEAPON")
                ? normalizeSwipeTargetCount(targetProfileOverride?.nearbySwipeTargetCount)
                : 0,
            selectedGoal: goal,
        });
        const rankNote = rank < mod.fusionLimit ? ` (rank ${rank}/${mod.fusionLimit})` : "";
        const effectSummary = requiredForObjective
            ? "Required to enable the Vile Discharge cycle objective."
            : parts.length > 0
                ? `Provides ${joinExplanationList(parts)}.`
                : "No direct effect is summarized here; its value may come from an interaction or utility outside this damage summary.";
        const scoreComparison = requiredForObjective
            ? `With this mod, the complete build scores ${fullScore.toFixed(1)} in the selected model; removing it leaves this objective unsupported at ${scoreWithout.toFixed(1)}.`
            : pctGain === null
                ? `With this mod, the complete build scores ${fullScore.toFixed(1)} in the selected model; without it, the same build scores ${scoreWithout.toFixed(1)}. Percentage change is undefined from a zero-score baseline.`
                : `With this mod, the complete build scores ${fullScore.toFixed(1)} in the selected model; without it, the same build scores ${scoreWithout.toFixed(1)} (${delta >= 0 ? `a ${pctGain.toFixed(1)}% increase` : `a ${Math.abs(pctGain).toFixed(1)}% decrease`} relative to the build without this mod).`;

        return {
            modName: mod.name, rank, maxRank: mod.fusionLimit,
            why: `${effectSummary}${rankNote} ${scoreComparison}${unmodeledLines.length > 0 ? ` Not scored: ${unmodeledLines.join(" ")}` : ""}`,
            statBefore: scoreWithout, statAfter: fullScore, delta, pctGain, requiredForObjective,
        };
    });

    const arcaneStep = explanationOptions.arcaneEffect
        ? (() => {
            const scoreWithoutArcane =
                precomputedStepScores?.withoutArcaneScore !== undefined
                    ? precomputedStepScores.withoutArcaneScore
                    : scoreSlotsForExplanation(fullSlots, fullRanks, null);
            const delta = fullScore - scoreWithoutArcane;
            const pctGain = scoreWithoutArcane > 0 ? (delta / scoreWithoutArcane) * 100 : null;
            const contribution = pctGain === null
                ? `With this Arcane, the complete build scores ${fullScore.toFixed(1)} in the selected model; without it, the same build scores ${scoreWithoutArcane.toFixed(1)}. Percentage change is undefined from a zero-score baseline.`
                : `With this Arcane, the complete build scores ${fullScore.toFixed(1)} in the selected model; without it, the same build scores ${scoreWithoutArcane.toFixed(1)} (${delta >= 0 ? `a ${pctGain.toFixed(1)}% increase` : `a ${Math.abs(pctGain).toFixed(1)}% decrease`} relative to the build without this Arcane).`;
            const arcaneEffect = normalizeArcaneEffect(explanationOptions.arcaneEffect);
            const arcaneParts = summarizeEffectStats(arcaneEffect);
            for (const conditional of arcaneEffect.conditionalEffects ?? []) {
                arcaneParts.push(summarizeConditionalEffect(conditional));
            }
            const arcaneSummary = arcaneParts.length > 0
                ? `Provides ${joinExplanationList(arcaneParts)}. `
                : "Its modeled stat details are not listed here. ";
            return {
                name: explanationOptions.arcaneName ?? "Selected arcane",
                rank: explanationOptions.arcaneRank,
                statBefore: scoreWithoutArcane,
                statAfter: fullScore,
                delta,
                pctGain,
                why: `${explanationOptions.arcaneRank === undefined ? "" : `Rank ${explanationOptions.arcaneRank}. `}${arcaneSummary}${contribution}`,
            };
        })()
        : undefined;

    const totalGain  = baseScore > 0 ? ((fullScore - baseScore) / baseScore) * 100 : 0;
    const totalMultiplier = baseScore > 0 ? fullScore / baseScore : 0;
    const strongestContributions = [...steps]
        .filter((step) => step.delta > 0)
        .sort((left, right) => right.delta - left.delta)
        .slice(0, 3);
    const scoreImprovingRemovals = [...steps]
        .filter((step) => step.delta < 0)
        .sort((left, right) => left.delta - right.delta)
        .slice(0, 3);
    const winningEdge = strongestContributions.length > 0
        ? `The largest score gains from keeping a mod in the full build, compared with removing it, are ${strongestContributions.map((step) => step.requiredForObjective
            ? `${step.modName} (required; removing it makes the objective unsupported)`
            : `${step.modName} (${step.pctGain === null ? "percentage change undefined" : `${step.pctGain >= 0 ? "+" : ""}${step.pctGain.toFixed(1)}%`})`).join(", ")}. These individual comparisons overlap, so they do not add up to the total build gain.`
        : scoreImprovingRemovals.length > 0
            ? `Removing ${scoreImprovingRemovals.map((step) => step.modName).join(", ")} improves the score in this target and model; review these selected mods.`
            : "Removing any one selected mod does not improve the score in this target and model.";
    const targetLabel = goal === "meleeDps"
        ? `using the selected Wiki Neutral-combo estimate${targetFaction ? ` and ${targetFaction} faction mod` : ""}`
        : targetFaction ? `vs ${targetFaction}` : "against the balanced target estimate";
    const { innerCount: nearbyEnemyCount, outerCount: nearbyGasOuterEnemyCount } =
        normalizeElectricGasNeighborCounts(
            targetProfileOverride?.nearbyEnemyCount,
            targetProfileOverride?.nearbyGasOuterEnemyCount,
        );
    const hasExplicitTargetPools = !!targetProfileOverride && [
        targetProfileOverride.health,
        targetProfileOverride.shields,
        targetProfileOverride.overguard,
        targetProfileOverride.armor,
    ].some((value) => Number.isFinite(value));
    const targetDetail = goal === "windowDps" && hasExplicitTargetPools
        ? " using the entered target pools; only damage applied to this target is scored, with neighbor collateral excluded"
        : goal === "vileDischargeDps" && hasExplicitTargetPools
            ? ` using the entered target pools and defenses; four rank-cap cycles repeat the same profile after kills, with the explosion centered on the selected target${nearbyEnemyCount > 0 ? ` and ${nearbyEnemyCount} same-profile neighbors in 0–3m` : ""}${nearbyGasOuterEnemyCount > 0 ? ` and ${nearbyGasOuterEnemyCount} same-profile neighbors in 3–6m` : ""}`
        : goal === "tennokaiDps" && hasExplicitTargetPools
            ? " using the entered target pools and defenses; the same target profile repeats after direct or Bleed-tick kills, with adjacent targets excluded"
        : goal !== "meleeDps" && hasExplicitTargetPools
            ? ` using the entered current-level pool and status assumptions${nearbyEnemyCount > 0 ? ` plus ${nearbyEnemyCount} same-profile nearby target${nearbyEnemyCount === 1 ? "" : "s"} inside 3m for Electric/Gas status damage` : ""}${nearbyGasOuterEnemyCount > 0 ? ` plus ${nearbyGasOuterEnemyCount} Gas target${nearbyGasOuterEnemyCount === 1 ? "" : "s"} in the 3–6m annulus, with area-uniform coverage from the steady-state cloud radius` : ""}${vulcanBlitzGroupScoreActive ? ` plus ${configuredVulcanBlitzNeighbors} Vulcan Blitz neighbor${configuredVulcanBlitzNeighbors === 1 ? "" : "s"} at a mean ${configuredVulcanBlitzDistance.toFixed(1)}m` : ""}${combustionBeamGroupScoreActive ? ` plus ${configuredCombustionBeamNeighbors} Combustion Beam neighbor${configuredCombustionBeamNeighbors === 1 ? "" : "s"} at a mean ${configuredCombustionBeamDistance.toFixed(1)}m` : ""}`
        : "";
    const groupScoreLabels = [
        ...(swipeGroupScoreActive ? ["Swipe"] : []),
        ...(vulcanBlitzGroupScoreActive ? ["Vulcan Blitz"] : []),
        ...(combustionBeamGroupScoreActive ? ["Combustion Beam"] : []),
    ];
    const scoreLabel = groupScoreLabels.length > 0
        ? `${groupScoreLabels.join(", ")} group score estimate${groupScoreLabels.length > 1 ? "s" : ""}`
        : goal === "timeToKill"
        ? "Screening proxy score"
        : goal === "windowDps" ? "Exact 5s attack-window average"
        : goal === "meleeDps" ? "Raw stance DPS estimate"
        : goal === "tennokaiDps" ? "Four-cycle direct + Slash Bleed DPS estimate"
        : goal === "vileDischargeDps" ? "Four-cycle direct + DoT + Alt-Fire DPS estimate" : "Selected build score";
    const encounterSummary = goal === "timeToKill" && explanationOptions.objectiveEncounter
        ? explanationOptions.objectiveEncounter.timeToKillSeconds === null
            ? ` Finite expected encounter reached its safety cap; fallback damage rate ${explanationOptions.objectiveEncounter.damagePerSecond.toFixed(1)}/s.`
            : ` Finite expected encounter TTK ${explanationOptions.objectiveEncounter.timeToKillSeconds.toFixed(2)}s at ${explanationOptions.objectiveEncounter.damagePerSecond.toFixed(1)} damage/s.`
        : "";
    const fixedWindowSummary = goal === "windowDps" && explanationOptions.fixedWindowObjective
        ? ` Damage events occurring during the half-open [0, ${explanationOptions.fixedWindowObjective.windowSeconds.toFixed(1)}s) interval contribute ${explanationOptions.fixedWindowObjective.damage.toFixed(1)} total damage, averaging ${explanationOptions.fixedWindowObjective.damagePerSecond.toFixed(1)} damage/s over the fixed window${explanationOptions.fixedWindowObjective.timeToKillSeconds === null ? " without defeating the target" : ` with a target defeat at ${explanationOptions.fixedWindowObjective.timeToKillSeconds.toFixed(2)}s`}. Status and attached-damage events at or after the endpoint, overkill, and attacks at the endpoint are excluded. Reload, kill, and other event-triggered mod buffs start inactive; their trigger history is not simulated.`
        : "";
    const initialChargeSummary = (goal === "timeToKill" || goal === "windowDps") && selectedStats.initialAttackDelaySeconds > 0
        ? ` The finite sequence assumes this charged attack starts uncharged and includes ${selectedStats.initialAttackDelaySeconds.toFixed(2)}s before its first hit.`
        : "";
    const summary    = `${goalLabel(goal)} ${targetLabel}${targetDetail}. ${scoreLabel}: ${fullScore.toFixed(1)}${baseScore > 0 ? ` (${totalMultiplier.toFixed(1)}x unmodded; ${totalGain >= 0 ? "+" : ""}${totalGain.toFixed(1)}%)` : ""}.${encounterSummary}${fixedWindowSummary}${initialChargeSummary}`;
    const encounterSearchNote = !explanationOptions.objectiveEncounter || explanationOptions.objectiveEncounter.candidatesEvaluated <= 1
        ? " Locked slots kept the returned build fixed, so no replacement search was run."
        : explanationOptions.objectiveEncounter.refined
            ? " Finite-encounter refinement improved the screening build."
            : " No finite-encounter candidate improved the screening build.";

    return {
        goal,
        targetFaction,
        steps,
        arcaneStep,
        summary,
        winningEdge,
        buildHighlights,
        comparisonNote: goal === "meleeDps"
            ? "The optimizer uses Initial conditional state and the selected Wiki Neutral-combo direct and forced-Slash multipliers with approximate combo timing. It ranks the raw stance estimate, not target-specific TTK; stance hit sequences, status application histories, combo generation/decay, heavy-attack behavior, and contact/position rules remain outside this objective."
            : goal === "tennokaiDps"
                ? "The optimizer compares the same expected four-cycle Normal Attack / Heavy Attack or centered Heavy Slam timeline shown in the Tennokai panel, followed by its full Slash Bleed tail. Direct attacks and ordered Slash ticks apply to current target pools; ticks bypass armor, stop when their target dies, and the next event starts against an identical profile. Relentless Combination contributes its rank-scaled expected combo gains on Slash applications and each landed tick, updating later combo tiers. Tennokai Status Chance affects modeled Slash applications; other status effects remain excluded. Numeric Heavy Attack wind-up, adjacent-target damage, melee range, and Truth's Flame's player-side curse/syndicate effects are not scored. Each selected direct-hit event is assumed to connect, so Opportunity's Reach's range is informational while its opportunity-window bonus is scored. For a pool over 24 candidates, a one-cycle score narrows the search to up to 24 mod families, keeps representative ranks, and searches with a 10-state beam; up to 10 finalists are re-scored on four cycles. This bounded cycle score is not finite TTK, five-second DPS, or a global-optimality result."
            : goal === "vileDischargeDps"
                ? "The optimizer compares a four-cycle Embolist Normal Attack timeline with Vile Discharge required. Expected primary hits and timed DoT ticks fill the selected rank cap; each release applies a modded 10 Impact contact hit without crit, status, or Multishot, then a separate centered Toxin explosion. Configured same-profile targets in the 0–3m and 3–6m bands receive the explosion; their average falloff is area-uniform and linearly interpolated from full damage at center to 20% at 6m because the Wiki gives only an approximate edge value. Reloads, the 1/2.5s Alt-Fire action lock, target pool defenses, status immunity, and repeated identical targets are represented. The model assumes release at the cap; overkill uses a raw-pool cap before defenses, status rolls use deterministic expected counts, and attack/cycle timing is a discrete event estimate. Dynamic armor/status history is excluded. For pools over 24 candidates, a one-cycle score keeps up to 24 mod families and representative ranks, then the leading ten beam builds are rescored on four cycles before bounded local refinement. This bounded score is not finite TTK, five-second DPS, a random-proc sample, or proof of a global optimum."
            : goal === "timeToKill"
            ? `Beam search and per-mod rows use a fast sustained-damage proxy; the finite-encounter pass first scores up to 12 effect-diverse legal beam finalists, then tests up to ${ENCOUNTER_TTK_REFINE_PASSES} passes of ${ENCOUNTER_REFINE_CANDIDATE_LIMIT} legal one-mod additions or replacements plus up to ${ENCOUNTER_REFINE_REMOVAL_LIMIT} legal single-mod removals. Each pass reserves ${ENCOUNTER_REFINE_PROXY_SHORTLIST} places for proxy leaders, then covers distinct element transitions, output families, and mod-effect families. When that shortlist stalls on a Shield/Overguard target, it first exact-scores up to ${ENCOUNTER_TTK_PURE_ELEMENT_TRANSITION_LIMIT} directed pure-element transitions and ${ENCOUNTER_TTK_CRITICAL_STATUS_TRANSITION_LIMIT} critical/status alternatives; after that—or when an Arcane-dependent move improves the exact score—the optimizer screens legal two-mod replacements from a ${ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT}-mod family-diverse pool and finite-scores up to ${ENCOUNTER_PAIR_REFINE_CANDIDATE_LIMIT} candidates. If those moves stall, it exact-scores up to ${ENCOUNTER_RANK_REALLOCATION_PROXY_SHORTLIST} additional legal combinations that remove one mod and rank up another retained mod. Mixed-pool encounters requiring at least ${ENCOUNTER_TTK_MULTI_SWAP_MIN_ATTACKS} attacks that still stall receive one family-diverse four-mod replacement scan from up to ${ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT} candidates, with up to ${ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT} combinations checked by the finite scorer. Every Expected TTK search then closes with up to ${ENCOUNTER_TTK_FINAL_EXACT_NEIGHBOR_PASSES} exact legal one-mod neighborhood passes, stopping when the neighborhood stalls. When Arcane optimization is enabled, every supplied candidate Arcane rank up to its owned-rank cap is exact-scored against the current mod list. For up to ${ARCANE_MOD_JOINT_PROXY_SHORTLIST_LIMIT} varied legal mod changes per pass, a fast Arcane estimate chooses a candidate effect and the complete finite-encounter score evaluates the combined move; small mod/Arcane pools are scored exactly. The Arcane is rechecked as the build changes, for up to ${ARCANE_MOD_JOINT_REFINE_PASSES} passes.${encounterSearchNote} A kill within 600 seconds outranks a capped encounter; shorter TTK wins between kills, and damage per second ranks builds when neither kills within the cap. Fractional status rolls remain mean-field estimates; this bounded search does not prove global optimality or random TTK.`
            : goal === "windowDps"
                ? `The optimizer screens builds with a fast sustained-damage proxy, then exact-scores legal effect-diverse finalists and bounded one-/two-mod additions, replacements, and single-mod removals. Its final fixed-window passes exact-scan the full legal one-mod neighborhood and keep improving until it stalls or reaches the pass cap. If earlier moves stall, it also exact-scores up to ${ENCOUNTER_RANK_REALLOCATION_PROXY_SHORTLIST} additional legal combinations that remove one mod and rank up another retained mod. When the target has Shields or Overguard, it exact-checks up to ${ENCOUNTER_MAGNETIC_DEFENSE_FACTION_CANDIDATE_LIMIT} faction-damage candidates against installed elemental slots, keeping only exact-score improvements. Attacks fire in the half-open [0, ${FIXED_WINDOW_DPS_SECONDS}s) interval; direct, status, and attached-damage events count only when they occur before the endpoint. Later status/attached events, attacks at the endpoint, and overkill are excluded, and damage stops when the target dies. Equal window scores prefer the shorter recorded kill time when both builds defeat the target. Realistic on-kill stacks start at zero because this objective does not reset targets; configured non-kill conditionals remain in effect. Damage/status outcomes are deterministic mean-field estimates, not Underframe's seeded sample mean. This bounded search does not prove global optimality or simulator/gameplay parity.`
            : `Each row re-scores the complete build with one mod removed. These effects overlap when mods interact; scores use the current optimizer model. When Arcane optimization is enabled, the optimizer checks a small, varied set of legal mod changes together with their Arcane effects, then rechecks the Arcane on the returned list. Small Arcane pools receive exact finite-encounter scoring. This bounded search and its leave-one-out rows do not prove a global optimum.`,
    };
}
