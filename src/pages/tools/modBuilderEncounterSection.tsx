// src/pages/tools/ModBuilder.tsx
// Weapon Mod Builder — complete implementation with:
//   polarity icons · mod rank selection · exilus slot · arcane slots ×2
//   riven mod (user-defined stats) · forma counter · multi-attack display
//   beam-search optimizer · owned/excluded/faction/capacity toggles
//   build save+compare · build reasoning · status effect tooltips

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    type BuildMathBreakdown,
    type OptimizeMode,
    GOAL_OPTIONS,
    fmt,
    readWarframeArmor,
    parseWarframeArmorInput,
    parseWarframeMaxEnergyInput,
    parseWarframeEnergyPercentInput,
    parseExternalHeatBonusPercentInput,
    readExternalHeatBonusPercent,
    generateBuildShareImage,
} from "./modBuilderExport";
import {
    isBurstTriggerType,
    clampMeleeComboMultiplier,
    getMeleeComboRules,
    supportsStanceLikeMods,
    usesMeleeDamageModel,
    type WeaponEntry,
} from "../../domain/catalog/weaponCatalog";
import {
    buildIncarnonCandidateConfigs,
    getIncarnonRecordForWeapon,
    selectIncarnonSearchShortlist,
    type IncarnonCandidateConfig,
    type IncarnonTier,
} from "../../domain/catalog/incarnonCatalog";
import { filterBuilderExpertVariants, getModsForWeapon, getStancesForWeapon, type ModEntry, type ModEffect, emptyEffect, SPRING_LOADED_BROADHEAD_PATH } from "../../domain/catalog/modCatalog";
import { OVERPRESSURED_ROUNDS_MOD_PATH } from "../../domain/catalog/modEffectUtils";
import { ENEMY_PROFILES, getEnemyProfile } from "../../domain/catalog/enemyProfiles";
import { getArcanesForWeapon, type ArcaneEntry } from "../../domain/catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "../../domain/logic/arcaneEffects";
import { getSentientIncisionDamageType } from "../../domain/logic/sentientIncision";
import { avgHitDamageMultiplier, calculateBuild, calculateBuildForExpectedEncounter, calculateMeleeAverageDps, estimatePelletHits, hasAccuracyAffectingPelletEffect, normalizeAvengingTruthIncomingDamageBlocked, normalizeBattacorAltFireChargeCount, normalizeCriticalMutationPriorKills, normalizeCriticalPrecisionHeadshotProjectiles, normalizeDeadlyManeuversShotsRemaining, normalizeDreadfulKillshotCurrentHealth, normalizeEnergyChannelEnergySpent, normalizeFluxOverdriveOscillatingStatusChancePercent, normalizeNecrophagicVigorHealthDrained, normalizeOverpressuredRoundsSpreadSnapshot, normalizeStrainInfectionCystCount, withoutBurstOnlyConditionalAssumptions, type ConditionalState, type MeleeAverageDpsParameters } from "../../domain/logic/damageCalc";
import { calculateTennokaiAttackTimeline, findSupportedTennokaiAttackPair } from "../../domain/logic/tennokaiTimeline";
import { calculateStaticDischargeCycle, DEFAULT_STATIC_DISCHARGE_FIRST_ANIMATION_SECONDS, normalizeStaticDischargeFirstAnimationSeconds, type StaticDischargeStartingOrder } from "../../domain/logic/staticDischargeCycle";
import { calculateVileDischargeTimeline } from "../../domain/logic/vileDischargeTimeline";
import { EXTERNAL_STATUS_TYPE_OPTIONS, normalizeExternalStatusTypes, type ExternalStatusType } from "../../domain/logic/uniqueStatusRules";
import { getWikiMeleeStanceCombo } from "../../domain/catalog/meleeStanceCombos";
import { optimizeBuild, explainBuild, getTargetProfileAssumptions, isFiniteObjectiveBetter, scoreOptimizerResultForConfiguration, FIXED_WINDOW_DPS_SECONDS, type OptimizeGoal, type BuildReasoning, type TargetProfileOverride } from "../../domain/logic/buildOptimizer";
import { normalizeElectricGasNeighborCounts, STANDARD_ENEMY_ARMOR_CAP, STATUS_DAMAGE_TYPES, type StatusDamageType } from "../../domain/logic/damageRuleset";
import { EXIMUS_BASE_OVERGUARD, applyEximusHealthBaseAdjustment, applyEximusShieldBaseAdjustment, applySteelPathStatMultiplier, enemyStatLevelMultiplier, getSteelPathEnemyLevel, scaleEnemyOverguard, scaleEnemyStat, type EnemyScalingFaction } from "../../domain/logic/enemyScaling";
import { calculateDirectDamageToInitialPools, simulateDirectAttackSequence, simulateExpectedWeaponEncounter, type DirectTargetDamageInput } from "../../domain/logic/targetDamage";
import { buildCustomRivenEntry, customRivenSupportsWeapon, type CustomRivenRecord } from "../../domain/rivens";
import {
    computeCapacity, countPolarityChanges, effectiveDrain,
    maxWeaponRank, type CapacityConfig,
} from "../../domain/logic/capacityCalc";
import { useTrackerStore } from "../../store/store";
import { getHighestOwnedArcaneRankWithFallback, hasOwnedArcane } from "../../domain/logic/arcaneInventory";
import { getModRankInventorySnapshot } from "../../domain/logic/modInventory";
import type { SavedBuild, SavedBuildPlannerConfig, SavedBuildTargetConfig } from "../../domain/models/userState";
import { WorkspaceSegmented, WorkspaceSegmentedButton } from "../../components/workspace/WorkspaceChrome";
import { getOptimizerWorkerCount, OptimizerResultCache, OptimizerWorkerPool } from "../../workers/optimizerWorkerPool";
import {
    getTargetHitLocationProfile, SLOT_COUNT,
    INCARNON_TIER_ORDER, INCARNON_TIER_LABELS, INCARNON_PATH_REFINEMENT_LIMIT,
    FACTIONS, ENEMY_SCALING_FACTIONS, VALENCE_ELEMENTS,
    EMPTY_COUNTS, EMPTY_MOD_RANKS, EMPTY_MOD_RANK_COUNTS, EMPTY_MOD_UNKNOWN_RANK_COUNTS,
    EMPTY_ARCANE_RANKS, EMPTY_CUSTOM_RIVENS,
    applyWeaponConfig, makeSelectedAttackWeapon, getSelectedIncarnonTierCount,
    getHighestSelectedIncarnonTier, maxOptimizerFormaForWeapon,
    shouldAutoInstallCatalyst, getBuilderDisplayModName, type BuildCfg, type DragSlotKind, type DragSlotRef, type ValenceElement,
} from "./modBuilderHelpers";
import {
    estimateGalvanizedPerStatusKillRate,
    buildDamageTypeSourceDescriptions, buildMathBreakdown, buildExportPayload,
} from "./modBuilderMath";
import {
    PolarityPicker, GoalChip, ModSlot, ArcaneSlot, WeaponSelector, ExclusionList,
    SavedBuildsPanel, OwnedModsPanel, OwnedArcanesPanel,
} from "./modBuilderPanels";
import {
    ModBuilderAdvancedAnalysisSection,
    ModBuilderIncarnonModal,
    ModBuilderMathModal,
    ModBuilderSidebarSection,
} from "./modBuilderStatsSection";
export function ModBuilderController() {
    const masteryRank      = useTrackerStore(s => s.state.player.masteryRank) ?? 0;
    const inventoryArcaneRanks = useTrackerStore(s => s.state.inventory.arcaneRanks ?? EMPTY_ARCANE_RANKS);
    const inventoryCounts = useTrackerStore(s => s.state.inventory.counts ?? EMPTY_COUNTS);
    const inventoryModRanks = useTrackerStore(s => s.state.inventory.modRanks ?? EMPTY_MOD_RANKS);
    const inventoryModRankCounts = useTrackerStore(s => s.state.inventory.modRankCounts ?? EMPTY_MOD_RANK_COUNTS);
    const inventoryModUnknownRankCounts = useTrackerStore(s => s.state.inventory.modUnknownRankCounts ?? EMPTY_MOD_UNKNOWN_RANK_COUNTS);
    const inventoryCustomRivens = useTrackerStore(s => s.state.inventory.customRivens ?? EMPTY_CUSTOM_RIVENS);

    const [weapon, setWeapon]          = useState<WeaponEntry | null>(null);
    const [slots, setSlots]            = useState<(ModEntry | null)[]>(Array(SLOT_COUNT).fill(null));
    const [ranks, setRanks]            = useState<number[]>(Array(SLOT_COUNT).fill(0));
    const [slotPols, setSlotPols]      = useState<string[]>(Array(SLOT_COUNT).fill(""));
    const [stanceMod, setStanceMod]    = useState<ModEntry | null>(null);
    const [stanceRank, setStanceRank]  = useState(0);
    const [stancePol, setStancePol]    = useState("");
    const meleeDpsInputs = useMemo(() => getWikiMeleeStanceCombo(stanceMod?.name), [stanceMod?.name]);
    // Exilus
    const [hasExilus, setHasExilus]    = useState(false);
    const [exilusMod, setExilusMod]    = useState<ModEntry | null>(null);
    const [exilusRank, setExilusRank]  = useState(0);
    const [exilusPol, setExilusPol]    = useState("");
    // Arcanes — weapons only have 1 arcane slot
    const [arcane1, setArcane1]        = useState<ArcaneEntry | null>(null);
    const [arcane1Rank, setArcane1Rank]= useState(0);
    const [includeArcaneStats, setIncludeArcaneStats] = useState(true);
    const [warframeArmorInput, setWarframeArmorInput] = useState("");
    const warframeArmor = parseWarframeArmorInput(warframeArmorInput);
    const [warframeMaxEnergyInput, setWarframeMaxEnergyInput] = useState("");
    const [warframeEnergyPercentInput, setWarframeEnergyPercentInput] = useState("");
    const warframeMaxEnergy = parseWarframeMaxEnergyInput(warframeMaxEnergyInput);
    const warframeEnergyPercent = parseWarframeEnergyPercentInput(warframeEnergyPercentInput);
    const arcaneEnergyContext = useMemo(() => ({ warframeMaxEnergy, warframeEnergyPercent }), [warframeMaxEnergy, warframeEnergyPercent]);
    // Attack mode selection
    const [selectedAttackIdx, setSelectedAttackIdx] = useState(0);
    // Excluded
    const [excluded, setExcluded]      = useState<Set<string>>(new Set());
    // Build config
    const [buildCfg, setBuildCfg]      = useState<BuildCfg>({
        weaponRank: 30,
        hasCatalyst: false,
        masteryRank,
        valenceBonusPct: 0.25,
        valenceElement: "heat",
        optimizeValenceElement: false,
        incarnonUnlockedTier: 0,
        incarnonSelectedOptionsByTier: {},
        optimizeIncarnonSelections: false,
    });
    // Optimizer
    const [goal, setGoal]              = useState<OptimizeGoal>("burst");
    const meleeDpsGoalAvailable = Boolean(
        weapon &&
        usesMeleeDamageModel(weapon.category) &&
        meleeDpsInputs &&
        (!weapon.attacks.length || weapon.attacks[selectedAttackIdx]?.name.toLowerCase().includes("normal attack")),
    );
    useEffect(() => {
        if (goal === "meleeDps" && weapon && !meleeDpsGoalAvailable) setGoal("burst");
    }, [goal, weapon, meleeDpsGoalAvailable]);
    const [conditionalMode, setConditionalMode] = useState<ConditionalState["mode"]>("realistic");
    const [externalConditionalStacks, setExternalConditionalStacks] = useState(1);
    const [externalStatusTypeCount, setExternalStatusTypeCount] = useState(0);
    const [externalVigilanteSetModCount, setExternalVigilanteSetModCount] = useState(0);
    const [externalGladiatorSetModCount, setExternalGladiatorSetModCount] = useState(0);
    const [externalNiraSetModCount, setExternalNiraSetModCount] = useState(0);
    const [strainInfectionCystsAtImpact, setStrainInfectionCystsAtImpact] = useState(0);
    const [dreadfulKillshotCurrentHealth, setDreadfulKillshotCurrentHealth] = useState(0);
    const [necrophagicVigorHealthDrained, setNecrophagicVigorHealthDrained] = useState(0);
    const [deadlyManeuversShotsRemaining, setDeadlyManeuversShotsRemaining] = useState(0);
    const [criticalPrecisionHeadshotProjectiles, setCriticalPrecisionHeadshotProjectiles] = useState(0);
    const [unseenDreadInvisibilityActive, setUnseenDreadInvisibilityActive] = useState(false);
    const [criticalMutationPriorKills, setCriticalMutationPriorKills] = useState(0);
    const [fluxOverdriveOscillatingStatusChancePercent, setFluxOverdriveOscillatingStatusChancePercent] = useState(0);
    const [energyChannelEnergySpent, setEnergyChannelEnergySpent] = useState(0);
    const [avengingTruthIncomingDamageBlocked, setAvengingTruthIncomingDamageBlocked] = useState(0);
    const [battacorAltFireChargeCount, setBattacorAltFireChargeCount] = useState(0);
    const [sentientBarrageNextDischargeReady, setSentientBarrageNextDischargeReady] = useState(false);
    const [externalStatusTypes, setExternalStatusTypes] = useState<ExternalStatusType[]>([]);
    const [externalStatusTypesOpen, setExternalStatusTypesOpen] = useState(false);
    const [targetStartsWithHeat, setTargetStartsWithHeat] = useState(false);
    const [externalHeatElementalDamageBonusPercentInput, setExternalHeatElementalDamageBonusPercentInput] = useState("0");
    const [externalHeatFactionDamageBonusPercentInput, setExternalHeatFactionDamageBonusPercentInput] = useState("0");
    const [playerSlidingAtImpact, setPlayerSlidingAtImpact] = useState(false);
    const [meleeComboMultiplier, setMeleeComboMultiplier] = useState(1);
    const [tennokaiRegularHitsBetweenHeavy, setTennokaiRegularHitsBetweenHeavy] = useState(4);
    const [tennokaiBlockedHitsBetweenHeavy, setTennokaiBlockedHitsBetweenHeavy] = useState(0);
    const [staticDischargeStartingOrder, setStaticDischargeStartingOrder] = useState<StaticDischargeStartingOrder>("spinThenOverhead");
    const [staticDischargeFirstAnimationSeconds, setStaticDischargeFirstAnimationSeconds] = useState(DEFAULT_STATIC_DISCHARGE_FIRST_ANIMATION_SECONDS);
    const [phantasmaChargeAmmo, setPhantasmaChargeAmmo] = useState(2);
    const [targetDistanceMeters, setTargetDistanceMeters] = useState<number | undefined>(undefined);
    const [attackFalloffDistanceMeters, setAttackFalloffDistanceMeters] = useState<number | undefined>(undefined);
    const [targetRadiusMeters, setTargetRadiusMeters] = useState<number | undefined>(undefined);
    const [overpressuredRoundsSpreadMinimumDegrees, setOverpressuredRoundsSpreadMinimumDegrees] = useState<number | undefined>(undefined);
    const [overpressuredRoundsSpreadMaximumDegrees, setOverpressuredRoundsSpreadMaximumDegrees] = useState<number | undefined>(undefined);
    const selectedFalloffAttack = weapon?.attacks[selectedAttackIdx];
    const linkedFalloffAttack = selectedFalloffAttack?.lingeringDamageRule
        ? weapon?.attacks.find((attack) => attack.name.trim().toLowerCase() ===
            selectedFalloffAttack.lingeringDamageRule?.componentAttackName.trim().toLowerCase())
        : undefined;
    const falloffRelevantAttacks = [selectedFalloffAttack, linkedFalloffAttack].filter((attack) =>
        Boolean(attack?.damageFalloff || attack?.maximumRangeMeters !== undefined || attack?.pelletSpreadCone),
    );
    const mausolonRangeNote = weapon?.name === "Mausolon" && selectedFalloffAttack
        ? selectedFalloffAttack.name === "Auto"
            ? weapon.variantLabel === "Archwing"
                ? "Archwing Auto lists both a 300 m hit-scan range and a 1,400–2,800 m falloff curve. These Wiki values conflict; this calculator applies the falloff curve and leaves 300 m informational pending direct verification."
                : weapon.variantLabel === "Atmosphere"
                    ? "Atmosphere Auto lists a 300 m hit-scan range and no direct falloff curve. Following the Wiki Range and Hitscan definitions, this profile treats attacks beyond 300 m as misses."
                    : undefined
            : selectedFalloffAttack.name === "Charged Shot Laser"
                ? "Both Mausolon profiles list a 300 m hit-scan range for this Laser and no direct falloff curve; the planner treats attacks beyond 300 m as misses."
                : undefined
        : undefined;
    const supportsKineticKiller = Boolean(getIncarnonRecordForWeapon(weapon)?.tiers.some((tier) =>
        tier.options.some((option) => option.id === "tier-4-kinetic-killer"),
    ));
    const meleeDpsModelNote = weapon && usesMeleeDamageModel(weapon.category)
        ? "Default burst and sustained DPS remain attack-rate estimates. The combo scenario scales Blood Rush, Weeping Wounds, and selected heavy-attack damage. The stats panel projects one-hit Heavy Attack Efficiency retention. Direct-hit TTK steps repeated Heavy Attacks and restores Initial Combo at 40 points/s; it still excludes attack-generated combo, Tennokai, stance sequences, and heavy-attack wind-up. DPS, finite status encounter, and optimizer scoring hold the entered tier across each scored hit. Stance DPS uses the selected stance's Wiki Neutral combo, including its direct and forced-Slash multipliers; Wiki timings are approximate and its comparison formula omits combo physical-damage bonuses."
        : "";
    const maxMeleeComboMultiplier = weapon ? getMeleeComboRules(weapon).maxMultiplier : 12;
    useEffect(() => {
        if (weapon) setMeleeComboMultiplier((current) => clampMeleeComboMultiplier(weapon, current));
    }, [weapon]);
    const conditionalState = useMemo<ConditionalState>(() => ({
        mode: conditionalMode,
        externalStacks: conditionalMode === "custom" ? externalConditionalStacks : undefined,
        externalStatusTypeCount,
        externalVigilanteSetModCount,
        externalGladiatorSetModCount,
        externalNiraSetModCount,
        strainInfectionCystsAtImpact,
        dreadfulKillshotCurrentHealth,
        necrophagicVigorHealthDrained,
        deadlyManeuversShotsRemaining,
        criticalPrecisionHeadshotProjectiles,
        unseenDreadInvisibilityActive,
        criticalMutationPriorKills,
        fluxOverdriveOscillatingStatusChancePercent,
        energyChannelEnergySpent: goal === "burst" ? normalizeEnergyChannelEnergySpent(energyChannelEnergySpent) : 0,
        avengingTruthIncomingDamageBlocked: goal === "burst"
            ? normalizeAvengingTruthIncomingDamageBlocked(avengingTruthIncomingDamageBlocked)
            : 0,
        battacorAltFireChargeCount,
        sentientBarrageNextDischargeReady,
        externalStatusTypes,
        externalHeatStatusPresenceProbability: targetStartsWithHeat ? 1 : 0,
        externalHeatElementalDamageBonus: parseExternalHeatBonusPercentInput(externalHeatElementalDamageBonusPercentInput) / 100,
        externalHeatFactionDamageBonus: parseExternalHeatBonusPercentInput(externalHeatFactionDamageBonusPercentInput) / 100,
        playerSlidingAtImpact: supportsKineticKiller && playerSlidingAtImpact,
        meleeComboMultiplier,
        tennokaiRegularHitsBetweenHeavy,
        tennokaiBlockedHitsBetweenHeavy,
        phantasmaChargeAmmo,
        targetDistanceMeters,
        attackFalloffDistanceMeters,
        targetRadiusMeters,
    }), [goal, conditionalMode, externalConditionalStacks, externalStatusTypeCount, externalVigilanteSetModCount, externalGladiatorSetModCount, externalNiraSetModCount, strainInfectionCystsAtImpact, dreadfulKillshotCurrentHealth, necrophagicVigorHealthDrained, deadlyManeuversShotsRemaining, criticalPrecisionHeadshotProjectiles, unseenDreadInvisibilityActive, criticalMutationPriorKills, fluxOverdriveOscillatingStatusChancePercent, energyChannelEnergySpent, avengingTruthIncomingDamageBlocked, battacorAltFireChargeCount, sentientBarrageNextDischargeReady, externalStatusTypes, targetStartsWithHeat, externalHeatElementalDamageBonusPercentInput, externalHeatFactionDamageBonusPercentInput, supportsKineticKiller, playerSlidingAtImpact, meleeComboMultiplier, tennokaiRegularHitsBetweenHeavy, tennokaiBlockedHitsBetweenHeavy, phantasmaChargeAmmo, targetDistanceMeters, attackFalloffDistanceMeters, targetRadiusMeters]);
    const activeBattacorScoringConditionalState = useMemo<ConditionalState>(() => goal === "burst"
        ? conditionalState
        : {
            ...conditionalState,
            battacorAltFireChargeCount: 0,
            sentientBarrageNextDischargeReady: false,
        }, [goal, conditionalState]);
    const respectCap = true;
    const [allowNonMax, setAllowNonMax]  = useState(false);
    const [onlyOwned, setOnlyOwned]      = useState(false);
    const [factionOn, setFactionOn]      = useState(false);
    const [faction, setFaction]          = useState("Grineer");
    const [selectedEnemyProfileId, setSelectedEnemyProfileId] = useState("");
    const [useCustomTargetStats, setUseCustomTargetStats] = useState(false);
    const [headshotRatePercent, setHeadshotRatePercent] = useState(0);
    const [nearbyEnemyCount, setNearbyEnemyCount] = useState(0);
    const [nearbyGasOuterEnemyCount, setNearbyGasOuterEnemyCount] = useState(0);
    const [nearbyBlastEnemyCount, setNearbyBlastEnemyCount] = useState(0);
    const [nearbySwipeTargetCount, setNearbySwipeTargetCount] = useState(0);
    const [nearbyVulcanBlitzEnemyCount, setNearbyVulcanBlitzEnemyCount] = useState(0);
    const [nearbyVulcanBlitzAverageDistanceMeters, setNearbyVulcanBlitzAverageDistanceMeters] = useState(3);
    const [nearbyAcidShellsEnemyCount, setNearbyAcidShellsEnemyCount] = useState(0);
    const [nearbyAcidShellsAverageDistanceMeters, setNearbyAcidShellsAverageDistanceMeters] = useState(5);
    const [nearbyThermomagneticShellsEnemyCount, setNearbyThermomagneticShellsEnemyCount] = useState(0);
    const [nearbyThermomagneticShellsAverageDistanceMeters, setNearbyThermomagneticShellsAverageDistanceMeters] = useState(3);
    const [nearbyCombustionBeamEnemyCount, setNearbyCombustionBeamEnemyCount] = useState(0);
    const [nearbyCombustionBeamAverageDistanceMeters, setNearbyCombustionBeamAverageDistanceMeters] = useState(9);
    const [isEximus, setIsEximus] = useState(false);
    const [bossBlastStackCap, setBossBlastStackCap] = useState(false);
    const [punctureVipStackCap, setPunctureVipStackCap] = useState(false);
    const [isSteelPath, setIsSteelPath] = useState(false);
    const [customTargetStats, setCustomTargetStats] = useState({ armor: 2700, health: 25000, shields: 0, overguard: 0 });
    const [scaleCustomTargetByLevel, setScaleCustomTargetByLevel] = useState(false);
    const [enemyScalingFaction, setEnemyScalingFaction] = useState<EnemyScalingFaction>("grineer");
    const [enemyBaseLevel, setEnemyBaseLevel] = useState(1);
    const [enemyCurrentLevel, setEnemyCurrentLevel] = useState(30);
    const [customToxinBypassesShields, setCustomToxinBypassesShields] = useState(true);
    const [enemyShieldGateHitMode, setEnemyShieldGateHitMode] = useState<"body" | "weakspot" | "blockedArea">("body");
    const [targetStatusImmunities, setTargetStatusImmunities] = useState<StatusDamageType[]>([]);
    const selectEnemyProfile = useCallback((profileId: string) => {
        const profile = getEnemyProfile(profileId);
        setSelectedEnemyProfileId(profile?.id ?? "");
        setIsEximus(false);
        setBossBlastStackCap(false);
        setPunctureVipStackCap(false);
        if (!profile) {
            setUseCustomTargetStats(false);
            return;
        }
        setFactionOn(true);
        setFaction(profile.faction);
        setUseCustomTargetStats(true);
        setCustomTargetStats({
            health: profile.health,
            shields: profile.shields,
            armor: profile.armor,
            overguard: profile.overguard,
        });
        setScaleCustomTargetByLevel(true);
        setEnemyScalingFaction(profile.scalingFaction);
        setEnemyBaseLevel(profile.baseLevel);
        setEnemyCurrentLevel(Math.max(30, profile.baseLevel));
        setCustomToxinBypassesShields(profile.toxinBypassesShields);
        setEnemyShieldGateHitMode("body");
        setTargetStatusImmunities([]);
    }, []);
    const resolvedCustomTargetStats = useMemo(() => {
        const effectiveLevel = getSteelPathEnemyLevel(enemyCurrentLevel, isSteelPath);
        if (!scaleCustomTargetByLevel) {
            return {
                ...customTargetStats,
                armor: Math.min(STANDARD_ENEMY_ARMOR_CAP, customTargetStats.armor),
                overguard: isEximus
                    ? scaleEnemyOverguard(EXIMUS_BASE_OVERGUARD, effectiveLevel)
                    : customTargetStats.overguard,
            };
        }
        const baseHealth = isEximus
            ? applyEximusHealthBaseAdjustment(
                customTargetStats.health,
                effectiveLevel,
                customTargetStats.shields > 0 || customTargetStats.armor > 0,
            )
            : customTargetStats.health;
        const baseShields = isEximus
            ? applyEximusShieldBaseAdjustment(customTargetStats.shields, effectiveLevel)
            : customTargetStats.shields;
        const health = scaleEnemyStat("health", baseHealth, enemyScalingFaction, enemyBaseLevel, effectiveLevel);
        const shields = scaleEnemyStat("shield", baseShields, enemyScalingFaction, enemyBaseLevel, effectiveLevel);
        return {
            health: applySteelPathStatMultiplier("health", health, isSteelPath),
            shields: applySteelPathStatMultiplier("shield", shields, isSteelPath),
            armor: scaleEnemyStat("armor", customTargetStats.armor, enemyScalingFaction, enemyBaseLevel, effectiveLevel),
            overguard: scaleEnemyOverguard(isEximus ? EXIMUS_BASE_OVERGUARD : customTargetStats.overguard, effectiveLevel),
        };
    }, [customTargetStats, scaleCustomTargetByLevel, enemyScalingFaction, enemyBaseLevel, enemyCurrentLevel, isEximus, isSteelPath]);
    const targetProfileOverride = useMemo<TargetProfileOverride | undefined>(() => {
        const selectedProfile = getEnemyProfile(selectedEnemyProfileId);
        if (!useCustomTargetStats) {
            const swipeTargetCount = weapon?.tags.includes("KAVAT_WEAPON") ? nearbySwipeTargetCount : 0;
            const vulcanBlitzTargetCount = weapon?.name === "Jat Kittag" ? nearbyVulcanBlitzEnemyCount : 0;
            const acidShellsTargetCount = weapon?.name === "Sobek" || weapon?.name === "Kuva Sobek" ? nearbyAcidShellsEnemyCount : 0;
            const thermomagneticShellsTargetCount = weapon && ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name)
                ? nearbyThermomagneticShellsEnemyCount
                : 0;
            const combustionBeamTargetCount = weapon?.tags.includes("BEAM") &&
                weapon.attacks[selectedAttackIdx]?.name === "Normal Attack" &&
                weapon.attacks[selectedAttackIdx]?.isAreaDamage !== true
                ? nearbyCombustionBeamEnemyCount
                : 0;
            if (!selectedProfile && (!factionOn || headshotRatePercent <= 0) && !isEximus && swipeTargetCount <= 0 && vulcanBlitzTargetCount <= 0 && acidShellsTargetCount <= 0 && thermomagneticShellsTargetCount <= 0 && combustionBeamTargetCount <= 0) return undefined;
            return {
                headshotHitRate: factionOn ? headshotRatePercent / 100 : 0,
                isEximusTarget: isEximus,
                ...(swipeTargetCount > 0 ? { nearbySwipeTargetCount: swipeTargetCount } : {}),
                ...(vulcanBlitzTargetCount > 0 ? {
                    nearbyVulcanBlitzEnemyCount: vulcanBlitzTargetCount,
                    nearbyVulcanBlitzAverageDistanceMeters,
                } : {}),
                ...(acidShellsTargetCount > 0 ? {
                    nearbyAcidShellsEnemyCount: acidShellsTargetCount,
                    nearbyAcidShellsAverageDistanceMeters,
                } : {}),
                ...(thermomagneticShellsTargetCount > 0 ? {
                    nearbyThermomagneticShellsEnemyCount: thermomagneticShellsTargetCount,
                    nearbyThermomagneticShellsAverageDistanceMeters,
                } : {}),
                ...(combustionBeamTargetCount > 0 ? {
                    nearbyCombustionBeamEnemyCount: combustionBeamTargetCount,
                    nearbyCombustionBeamAverageDistanceMeters,
                } : {}),
                isSteelPathTarget: false,
                ...(selectedProfile ? {
                    headshotMultiplier: selectedProfile.headshotMultiplier,
                    criticalHeadshotMultiplier: selectedProfile.criticalHeadshotMultiplier,
                    headIsWeakPoint: selectedProfile.headIsWeakPoint,
                } : {}),
            };
        }
        const hasActiveOverguard = resolvedCustomTargetStats.overguard > 0;
        const statusStackCaps = {
            ...(bossBlastStackCap ? { blast: 4 } : {}),
            ...(punctureVipStackCap ? { puncture: 3 } : {}),
        };
        const acidShellsTargetCount = weapon?.name === "Sobek" || weapon?.name === "Kuva Sobek" ? nearbyAcidShellsEnemyCount : 0;
        const thermomagneticShellsTargetCount = weapon && ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name)
            ? nearbyThermomagneticShellsEnemyCount
            : 0;
        const combustionBeamTargetCount = weapon?.tags.includes("BEAM") &&
            weapon.attacks[selectedAttackIdx]?.name === "Normal Attack" &&
            weapon.attacks[selectedAttackIdx]?.isAreaDamage !== true
            ? nearbyCombustionBeamEnemyCount
            : 0;
        return {
            ...resolvedCustomTargetStats,
            headshotHitRate: factionOn ? headshotRatePercent / 100 : 0,
            isEximusTarget: isEximus,
            ...(selectedProfile ? {
                headshotMultiplier: selectedProfile.headshotMultiplier,
                criticalHeadshotMultiplier: selectedProfile.criticalHeadshotMultiplier,
                headIsWeakPoint: selectedProfile.headIsWeakPoint,
            } : {}),
            armorBaseValue: scaleCustomTargetByLevel
                ? customTargetStats.armor
                : Math.min(STANDARD_ENEMY_ARMOR_CAP, customTargetStats.armor),
            armorLevelMultiplier: scaleCustomTargetByLevel
                ? enemyStatLevelMultiplier(
                    "armor",
                    enemyScalingFaction,
                    enemyBaseLevel,
                    getSteelPathEnemyLevel(enemyCurrentLevel, isSteelPath),
                )
                : 1,
            description: isSteelPath
                ? `Steel Path: mission level ${enemyCurrentLevel} becomes ${getSteelPathEnemyLevel(enemyCurrentLevel, true)}; Health and Shields ×2.5, with no separate Armor multiplier.`
                : undefined,
            hasOverguard: hasActiveOverguard,
            crowdControlImmune: hasActiveOverguard,
            toxinBypassesShields: customToxinBypassesShields,
            enemyShieldGateHitMode,
            nearbyEnemyCount,
            nearbyGasOuterEnemyCount,
            nearbyBlastEnemyCount,
            ...(weapon?.tags.includes("KAVAT_WEAPON") ? { nearbySwipeTargetCount } : {}),
            ...(weapon?.name === "Jat Kittag" && nearbyVulcanBlitzEnemyCount > 0 ? {
                nearbyVulcanBlitzEnemyCount,
                nearbyVulcanBlitzAverageDistanceMeters,
            } : {}),
            ...(acidShellsTargetCount > 0 ? {
                nearbyAcidShellsEnemyCount: acidShellsTargetCount,
                nearbyAcidShellsAverageDistanceMeters,
                acidShellsMaxHealthBeforeSteelPath: resolvedCustomTargetStats.health / (isSteelPath ? 2.5 : 1),
            } : {}),
            ...(thermomagneticShellsTargetCount > 0 ? {
                nearbyThermomagneticShellsEnemyCount: thermomagneticShellsTargetCount,
                nearbyThermomagneticShellsAverageDistanceMeters,
            } : {}),
            ...(combustionBeamTargetCount > 0 ? {
                nearbyCombustionBeamEnemyCount: combustionBeamTargetCount,
                nearbyCombustionBeamAverageDistanceMeters,
            } : {}),
            isSteelPathTarget: isSteelPath,
            // Cold's four-stack cap and crowd-control immunity follow active
            // Overguard; Radiation can apply but its effects remain suppressed.
            statusImmuneTypes: targetStatusImmunities,
            statusStackCaps,
        };
    }, [useCustomTargetStats, factionOn, headshotRatePercent, selectedEnemyProfileId, resolvedCustomTargetStats, customTargetStats.armor, scaleCustomTargetByLevel, enemyScalingFaction, enemyBaseLevel, customToxinBypassesShields, enemyShieldGateHitMode, nearbyEnemyCount, nearbyGasOuterEnemyCount, nearbyBlastEnemyCount, nearbySwipeTargetCount, nearbyVulcanBlitzEnemyCount, nearbyVulcanBlitzAverageDistanceMeters, nearbyAcidShellsEnemyCount, nearbyAcidShellsAverageDistanceMeters, nearbyThermomagneticShellsEnemyCount, nearbyThermomagneticShellsAverageDistanceMeters, nearbyCombustionBeamEnemyCount, nearbyCombustionBeamAverageDistanceMeters, weapon, selectedAttackIdx, targetStatusImmunities, bossBlastStackCap, punctureVipStackCap, isSteelPath, enemyCurrentLevel, isEximus]);
    const targetHeadIsWeakPoint = getTargetProfileAssumptions(faction, targetProfileOverride).headIsWeakPoint;
    const [allowCatalyst, setAllowCatalyst] = useState(false);
    const [allowForma, setAllowForma]    = useState(false);
    const [maxFormaAllowed, setMaxFormaAllowed] = useState(9);
    const [optExilus, setOptExilus]      = useState(false);
    const [optArcane, setOptArcane]      = useState(false);
    const [showOptimizeOptions, setShowOptimizeOptions] = useState(false);
    // UI
    const [infoTab, setInfoTab]        = useState<"stats"|"why">("stats");
    const [reasoning, setReasoning]    = useState<BuildReasoning | null>(null);
    const [reasoningMath, setReasoningMath] = useState<BuildMathBreakdown | null>(null);
    const [reasoningContextAtOptimization, setReasoningContextAtOptimization] = useState<string | null>(null);
    const currentReasoningContextKey = useMemo(() => JSON.stringify({
        goal,
        conditionalState,
        selectedAttackIdx,
        targetFaction: factionOn ? faction : "",
        targetProfileOverride,
    }), [goal, conditionalState, selectedAttackIdx, factionOn, faction, targetProfileOverride]);
    const displayedReasoning = reasoningContextAtOptimization === currentReasoningContextKey ? reasoning : null;
    useEffect(() => {
        setReasoningMath(null);
    }, [meleeDpsInputs]);
    const [showMathWindow, setShowMathWindow] = useState(false);
    const [tab, setTab]                = useState<"build"|"saves"|"owned"|"ownedArcanes"|"exclude">("build");
    const [optimizing, setOptimizing]  = useState(false);
    const [optimizerProgress, setOptimizerProgress] = useState<string | null>(null);
    const [optimizerNotice, setOptimizerNotice] = useState<string | null>(null);
    const optimizerPoolRef = useRef<OptimizerWorkerPool | null>(null);
    const optimizerResultCacheRef = useRef<OptimizerResultCache | null>(null);
    if (!optimizerResultCacheRef.current) optimizerResultCacheRef.current = new OptimizerResultCache();
    const optimizerCancelledRef = useRef(false);
    const optimizerApplyingRef = useRef(false);
    const cancelOptimization = useCallback(() => {
        if (optimizerApplyingRef.current || (!optimizerPoolRef.current && !optimizing)) return;
        optimizerCancelledRef.current = true;
        optimizerPoolRef.current?.dispose(new Error("Optimization cancelled."));
        optimizerPoolRef.current = null;
        setOptimizerProgress(null);
        setOptimizerNotice("Optimization cancelled.");
        setOptimizing(false);
    }, [optimizing]);
    const [copiedExport, setCopiedExport] = useState(false);
    const [sharingBuildImage, setSharingBuildImage] = useState(false);
    const [sharedBuildImage, setSharedBuildImage] = useState(false);
    const [draggedSlot, setDraggedSlot] = useState<DragSlotRef | null>(null);
    const [dragOverSlot, setDragOverSlot] = useState<DragSlotRef | null>(null);
    const [optimizeMode, setOptimizeMode] = useState<OptimizeMode>("optimize");
    const [incarnonPickerTier, setIncarnonPickerTier] = useState<IncarnonTier | null>(null);
    const incarnonDialogRef = useRef<HTMLDivElement | null>(null);
    const mathDialogRef = useRef<HTMLDivElement | null>(null);
    const savedPlannerConfig = useMemo<SavedBuildPlannerConfig>(() => {
        const gasNeighborCounts = normalizeElectricGasNeighborCounts(nearbyEnemyCount, nearbyGasOuterEnemyCount);
        const target: SavedBuildTargetConfig = {
            enabled: factionOn,
            faction,
            headshotRatePercent,
            enemyProfileId: selectedEnemyProfileId || undefined,
            isEximus,
            bossBlastStackCap,
            punctureVipStackCap,
            isSteelPath,
            useCustomStats: useCustomTargetStats,
            baseStats: { ...customTargetStats },
            scaleByLevel: scaleCustomTargetByLevel,
            scalingFaction: enemyScalingFaction,
            baseLevel: enemyBaseLevel,
            currentLevel: enemyCurrentLevel,
            toxinBypassesShields: customToxinBypassesShields,
            enemyShieldGateHitMode,
            nearbyEnemyCount: gasNeighborCounts.innerCount,
            nearbyGasOuterEnemyCount: gasNeighborCounts.outerCount,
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
            statusImmunities: [...targetStatusImmunities],
        };
        return {
            goal,
            conditionalMode,
            externalConditionalStacks,
            externalStatusTypeCount,
            externalVigilanteSetModCount,
            externalGladiatorSetModCount,
            externalNiraSetModCount,
            strainInfectionCystsAtImpact,
            dreadfulKillshotCurrentHealth,
            necrophagicVigorHealthDrained,
            deadlyManeuversShotsRemaining,
            criticalPrecisionHeadshotProjectiles,
            unseenDreadInvisibilityActive,
            criticalMutationPriorKills,
            fluxOverdriveOscillatingStatusChancePercent,
            energyChannelEnergySpent,
            avengingTruthIncomingDamageBlocked,
            battacorAltFireChargeCount,
            sentientBarrageNextDischargeReady,
            externalStatusTypes,
            targetStartsWithHeat,
            externalHeatElementalDamageBonusPercent: parseExternalHeatBonusPercentInput(
                externalHeatElementalDamageBonusPercentInput,
            ),
            externalHeatFactionDamageBonusPercent: parseExternalHeatBonusPercentInput(
                externalHeatFactionDamageBonusPercentInput,
            ),
            playerSlidingAtImpact: supportsKineticKiller && playerSlidingAtImpact,
            meleeComboMultiplier,
            tennokaiRegularHitsBetweenHeavy,
            tennokaiBlockedHitsBetweenHeavy,
            staticDischargeStartingOrder,
            staticDischargeFirstAnimationSeconds,
            phantasmaChargeAmmo,
            targetDistanceMeters,
            attackFalloffDistanceMeters,
            targetRadiusMeters,
            overpressuredRoundsSpreadMinimumDegrees,
            overpressuredRoundsSpreadMaximumDegrees,
            warframeArmor,
            warframeMaxEnergy,
            warframeEnergyPercent,
            attackIndex: selectedAttackIdx,
            attackName: weapon?.attacks[selectedAttackIdx]?.name,
            target,
            optimizerOptions: {
                allowNonMax,
                onlyOwned,
                allowCatalyst,
                allowForma,
                maxFormaAllowed,
                optimizeExilus: optExilus,
                optimizeArcane: optArcane,
                excludedModUniqueNames: [...excluded],
            },
        };
    }, [
        allowCatalyst,
        allowForma,
        allowNonMax,
        conditionalMode,
        customTargetStats,
        customToxinBypassesShields,
        enemyShieldGateHitMode,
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
        enemyBaseLevel,
        enemyCurrentLevel,
        enemyScalingFaction,
        isEximus,
        bossBlastStackCap,
        punctureVipStackCap,
        isSteelPath,
        excluded,
        externalConditionalStacks,
        externalStatusTypeCount,
        externalVigilanteSetModCount,
        externalGladiatorSetModCount,
        externalNiraSetModCount,
        strainInfectionCystsAtImpact,
        dreadfulKillshotCurrentHealth,
            necrophagicVigorHealthDrained,
        deadlyManeuversShotsRemaining,
        criticalPrecisionHeadshotProjectiles,
        unseenDreadInvisibilityActive,
        criticalMutationPriorKills,
        fluxOverdriveOscillatingStatusChancePercent,
        energyChannelEnergySpent,
        avengingTruthIncomingDamageBlocked,
        battacorAltFireChargeCount,
        sentientBarrageNextDischargeReady,
        externalStatusTypes,
        targetStartsWithHeat,
        externalHeatElementalDamageBonusPercentInput,
        externalHeatFactionDamageBonusPercentInput,
        playerSlidingAtImpact,
        supportsKineticKiller,
        meleeComboMultiplier,
        tennokaiRegularHitsBetweenHeavy,
        tennokaiBlockedHitsBetweenHeavy,
        staticDischargeStartingOrder,
        staticDischargeFirstAnimationSeconds,
        phantasmaChargeAmmo,
        targetDistanceMeters,
        attackFalloffDistanceMeters,
        targetRadiusMeters,
        overpressuredRoundsSpreadMinimumDegrees,
        overpressuredRoundsSpreadMaximumDegrees,
        warframeArmor,
        warframeMaxEnergy,
        warframeEnergyPercent,
        faction,
        factionOn,
        headshotRatePercent,
        goal,
        maxFormaAllowed,
        optArcane,
        optExilus,
        onlyOwned,
        scaleCustomTargetByLevel,
        selectedAttackIdx,
        selectedEnemyProfileId,
        targetStatusImmunities,
        useCustomTargetStats,
        weapon,
    ]);

    useEffect(() => () => {
        optimizerCancelledRef.current = true;
        optimizerPoolRef.current?.dispose(new Error("Build optimizer was closed."));
        optimizerPoolRef.current = null;
    }, []);

    useEffect(() => {
        setBuildCfg((prev) => {
            if (prev.masteryRank === masteryRank) return prev;
            return { ...prev, masteryRank };
        });
    }, [masteryRank]);

    useEffect(() => {
        const maxForWeapon = maxOptimizerFormaForWeapon(weapon);
        setMaxFormaAllowed((prev) => Math.min(Math.max(1, prev), maxForWeapon));
    }, [weapon]);

    function setIncarnonTierSelection(tier: IncarnonTier, optionId: string) {
        setBuildCfg((prev) => {
            const nextSelections = {
                ...prev.incarnonSelectedOptionsByTier,
                [tier]: optionId,
            };
            return {
                ...prev,
                incarnonUnlockedTier: getHighestSelectedIncarnonTier(nextSelections),
                incarnonSelectedOptionsByTier: nextSelections,
            };
        });
        setIncarnonPickerTier(null);
        setReasoning(null);
        setReasoningMath(null);
        setShowMathWindow(false);
    }

    function clearIncarnonTierSelection(tier: IncarnonTier) {
        setBuildCfg((prev) => {
            const nextSelections = { ...prev.incarnonSelectedOptionsByTier };
            delete nextSelections[tier];
            return {
                ...prev,
                incarnonUnlockedTier: getHighestSelectedIncarnonTier(nextSelections),
                incarnonSelectedOptionsByTier: nextSelections,
                optimizeIncarnonSelections: getSelectedIncarnonTierCount(nextSelections) > 0 ? prev.optimizeIncarnonSelections : false,
            };
        });
        setIncarnonPickerTier(null);
        setReasoning(null);
        setReasoningMath(null);
        setShowMathWindow(false);
    }

    function resetBuildForWeapon(w: WeaponEntry, opts?: { resetConfig?: boolean }) {
        setSlots(Array(SLOT_COUNT).fill(null));
        setRanks(Array(SLOT_COUNT).fill(0));
        const pols = Array(SLOT_COUNT).fill("") as string[];
        w.polarities.forEach((p, i) => { if (i < SLOT_COUNT) pols[i] = p; });
        setSlotPols(pols);
        const builtInStance = getStancesForWeapon(w).find((mod) => mod.isBuiltIn) ?? null;
        setStanceMod(builtInStance); setStanceRank(builtInStance ? builtInStance.fusionLimit : 0); setStancePol(w.stancePolarity ?? "");
        setExilusMod(null); setExilusRank(0); setExilusPol(""); setHasExilus(false);
        setArcane1(null); setArcane1Rank(0);
        setSelectedAttackIdx(0);
        setPhantasmaChargeAmmo(2);
        setTargetDistanceMeters(undefined);
        setAttackFalloffDistanceMeters(undefined);
        setTargetRadiusMeters(undefined);
        setIncarnonPickerTier(null);
        setShowMathWindow(false);
        if (opts?.resetConfig) {
            setBuildCfg(p => ({
                ...p,
                weaponRank: 30,
                hasCatalyst: false,
                valenceBonusPct: 0.25,
                valenceElement: "heat",
                optimizeValenceElement: false,
                incarnonUnlockedTier: 0,
                incarnonSelectedOptionsByTier: {},
                optimizeIncarnonSelections: false,
            }));
        }
        setReasoning(null);
        setReasoningMath(null);
        setShowMathWindow(false);
    }

    function handleSelectWeapon(w: WeaponEntry) {
        setWeapon(w);
        resetBuildForWeapon(w, { resetConfig: true });
    }

    const compatMods   = useMemo(() => {
        if (!weapon) return [];
        const baseMods = getModsForWeapon(weapon);
        const customRivens = inventoryCustomRivens
            .filter((riven: CustomRivenRecord) => !riven.importStatus || riven.importStatus === "ready")
            .filter((riven: CustomRivenRecord) => customRivenSupportsWeapon(riven, weapon))
            .map((riven: CustomRivenRecord) => buildCustomRivenEntry(riven));
        return [...filterBuilderExpertVariants(baseMods), ...customRivens];
    }, [weapon, inventoryCustomRivens]);
    const stanceMods   = useMemo(() => {
        if (!weapon) return [];
        const mods = getStancesForWeapon(weapon);
        return filterBuilderExpertVariants(mods);
    }, [weapon]);
    const fixedStanceMod = useMemo(() => {
        if (!weapon) return null;
        return stanceMods.find((mod) => mod.isBuiltIn) ?? null;
    }, [weapon, stanceMods]);
    const weaponArcanes = useMemo(() => weapon ? getArcanesForWeapon(weapon) : [], [weapon]);
    const hasEnergyScaledArcanes = weaponArcanes.some((entry) => !!entry.energyScaledMultishot);
    const selectedArcaneEnergyEffect = arcane1?.energyScaledMultishot
        ? getArcaneEffectAtRank(arcane1, arcane1Rank, warframeArmor, false, arcaneEnergyContext)
        : null;
    const warframeEnergyArcanePanel = hasEnergyScaledArcanes ? (
        <div className="mt-2 space-y-1.5 rounded-lg border border-violet-900/50 bg-violet-950/15 p-2">
            <div className="text-[10px] font-semibold text-slate-300">Warframe Energy · Primary Overcharge</div>
            <div className="grid grid-cols-2 gap-2">
                <label className="block text-[9px] text-slate-400">
                    Max Energy
                    <input
                        id="warframe-max-energy-input"
                        aria-label="Warframe Maximum Energy for Primary Overcharge"
                        type="number"
                        min={0}
                        max={10000}
                        step={1}
                        value={warframeMaxEnergyInput}
                        onChange={(event) => setWarframeMaxEnergyInput(event.target.value)}
                        placeholder="Max energy"
                        className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 placeholder:text-slate-600"
                    />
                </label>
                <label className="block text-[9px] text-slate-400">
                    Current Energy (%)
                    <input
                        id="warframe-energy-percent-input"
                        aria-label="Current Warframe Energy percent for Primary Overcharge"
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={warframeEnergyPercentInput}
                        onChange={(event) => setWarframeEnergyPercentInput(event.target.value)}
                        placeholder="0–100"
                        className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 placeholder:text-slate-600"
                    />
                </label>
            </div>
            <p className="text-[9px] leading-relaxed text-slate-500">At 90% current Energy, Primary Overcharge adds 35% of Max Energy as Multishot, up to its rank cap. This is a static scenario; energy use and regeneration during an encounter are not simulated. Both values are saved with this planner build.</p>
            {(arcane1?.energyScaledMultishot || optArcane) && (warframeMaxEnergy === undefined || warframeEnergyPercent === undefined) && (
                <p role="status" className="text-[9px] leading-relaxed text-amber-300">Energy-dependent Arcane bonuses are not calculated or considered by Auto Optimize until both values are entered.</p>
            )}
            {selectedArcaneEnergyEffect && (
                <p className="text-[9px] text-violet-300">Selected rank bonus: +{(((selectedArcaneEnergyEffect.multishotBonus ?? 0) * 100).toFixed(1))}% Multishot.</p>
            )}
        </div>
    ) : null;
    const incarnonRecord = useMemo(() => getIncarnonRecordForWeapon(weapon), [weapon]);
    const selectedIncarnonTierCount = useMemo(
        () => getSelectedIncarnonTierCount(buildCfg.incarnonSelectedOptionsByTier),
        [buildCfg.incarnonSelectedOptionsByTier],
    );
    const activeIncarnonTier = useMemo(
        () => incarnonPickerTier ? incarnonRecord?.tiers.find((tier) => tier.tier === incarnonPickerTier) ?? null : null,
        [incarnonPickerTier, incarnonRecord],
    );
    useEffect(() => {
        if (!activeIncarnonTier && !showMathWindow) return;

        const dialog = showMathWindow ? mathDialogRef.current : incarnonDialogRef.current;
        if (!dialog) return;

        const previouslyFocused = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const previousOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = "hidden";
        dialog.focus();

        function onKeyDown(event: KeyboardEvent) {
            const activeModal = Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]')).at(-1);
            if (activeModal !== dialog) return;

            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                if (showMathWindow) setShowMathWindow(false);
                else setIncarnonPickerTier(null);
                return;
            }
            if (event.key !== "Tab") return;

            const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
                'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            ));
            if (focusable.length === 0) {
                event.preventDefault();
                dialog.focus();
                return;
            }

            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
                event.preventDefault();
                last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
            } else if (!dialog.contains(document.activeElement)) {
                event.preventDefault();
                first?.focus();
            }
        }

        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            document.documentElement.style.overflow = previousOverflow;
            if (previouslyFocused?.isConnected) previouslyFocused.focus();
        };
    }, [activeIncarnonTier, showMathWindow]);
    useEffect(() => {
        if (!incarnonPickerTier) return;
        if (!incarnonRecord?.tiers.some((tier) => tier.tier === incarnonPickerTier)) {
            setIncarnonPickerTier(null);
        }
    }, [incarnonPickerTier, incarnonRecord]);
    const trackableMods = useMemo(() => {
        const seen = new Set<string>();
        const out: ModEntry[] = [];
        for (const mod of [...compatMods, ...stanceMods]) {
            if (seen.has(mod.uniqueName)) continue;
            seen.add(mod.uniqueName);
            out.push(mod);
        }
        return out;
    }, [compatMods, stanceMods]);
    const ownedSet     = useMemo(() => new Set(
        trackableMods
            .filter(mod => mod.compatBucket === "Riven" || Number(inventoryCounts[`mods:${mod.path}`] ?? inventoryCounts[mod.path] ?? 0) > 0)
            .map(mod => mod.uniqueName)
    ), [trackableMods, inventoryCounts]);
    const ownedModMaxRankByUniqueName = useMemo(() => {
        const out: Record<string, number> = {};
        for (const mod of trackableMods) {
            if (mod.compatBucket === "Riven") {
                out[mod.uniqueName] = mod.fusionLimit;
                continue;
            }
            const ownedCount = Number(inventoryCounts[`mods:${mod.path}`] ?? inventoryCounts[mod.path] ?? 0);
            if (ownedCount <= 0) continue;
            const snapshot = getModRankInventorySnapshot(
                mod.path,
                ownedCount,
                mod.fusionLimit,
                inventoryModRanks[mod.path],
                inventoryModRankCounts,
                inventoryModUnknownRankCounts,
            );
            out[mod.uniqueName] = snapshot.highestOwnedRank ?? 0;
        }
        return out;
    }, [trackableMods, inventoryCounts, inventoryModRanks, inventoryModRankCounts, inventoryModUnknownRankCounts]);
    const ownedModRankCountsByUniqueName = useMemo(() => {
        const out: Record<string, Record<string, number>> = {};
        for (const mod of trackableMods) {
            if (mod.compatBucket === "Riven") continue;
            const ownedCount = Number(inventoryCounts[`mods:${mod.path}`] ?? inventoryCounts[mod.path] ?? 0);
            if (ownedCount <= 0) continue;
            const snapshot = getModRankInventorySnapshot(
                mod.path,
                ownedCount,
                mod.fusionLimit,
                inventoryModRanks[mod.path],
                inventoryModRankCounts,
                inventoryModUnknownRankCounts,
            );
            out[mod.uniqueName] = snapshot.rankCounts;
        }
        return out;
    }, [trackableMods, inventoryCounts, inventoryModRanks, inventoryModRankCounts, inventoryModUnknownRankCounts]);
    const ownedModUnknownRankCountsByUniqueName = useMemo(() => {
        const out: Record<string, number> = {};
        for (const mod of trackableMods) {
            if (mod.compatBucket === "Riven") continue;
            const ownedCount = Number(inventoryCounts[`mods:${mod.path}`] ?? inventoryCounts[mod.path] ?? 0);
            if (ownedCount <= 0) continue;
            const snapshot = getModRankInventorySnapshot(
                mod.path,
                ownedCount,
                mod.fusionLimit,
                inventoryModRanks[mod.path],
                inventoryModRankCounts,
                inventoryModUnknownRankCounts,
            );
            out[mod.uniqueName] = snapshot.unknownCount;
        }
        return out;
    }, [trackableMods, inventoryCounts, inventoryModRanks, inventoryModRankCounts, inventoryModUnknownRankCounts]);
    const ownedArcaneUniqueNames = useMemo(() => {
        const set = new Set<string>();
        for (const arcane of weaponArcanes) {
            const totalByCounts = Number(inventoryCounts[`mods:${arcane.uniqueName}`] ?? inventoryCounts[arcane.uniqueName] ?? 0);
            if (hasOwnedArcane(inventoryArcaneRanks[arcane.uniqueName], totalByCounts)) {
                set.add(arcane.uniqueName);
            }
        }
        return set;
    }, [weaponArcanes, inventoryArcaneRanks, inventoryCounts]);
    const ownedArcaneMaxRankByUniqueName = useMemo(() => {
        const out: Record<string, number> = {};
        for (const arcane of weaponArcanes) {
            const rankCounts = inventoryArcaneRanks[arcane.uniqueName] ?? {};
            const fallbackCount = Number(inventoryCounts[`mods:${arcane.uniqueName}`] ?? inventoryCounts[arcane.uniqueName] ?? 0);
            const highestOwnedRank = getHighestOwnedArcaneRankWithFallback(rankCounts, fallbackCount);
            if (highestOwnedRank !== null) {
                out[arcane.uniqueName] = Math.min(arcane.maxRank, highestOwnedRank);
            }
        }
        return out;
    }, [weaponArcanes, inventoryArcaneRanks, inventoryCounts]);
    const usedGroups   = useMemo(() => {
        const s = new Set(slots.filter(Boolean).map(m => m!.incompatibilityGroup));
        if (stanceMod) s.add(stanceMod.incompatibilityGroup);
        if (exilusMod) s.add(exilusMod.incompatibilityGroup);
        return s;
    }, [slots, stanceMod, exilusMod]);
    const maxOptimizerForma = useMemo(() => maxOptimizerFormaForWeapon(weapon), [weapon]);
    const optimizerInputSignature = useMemo(() => JSON.stringify({
        weapon: weapon?.uniqueName,
        attack: selectedAttackIdx,
        goal,
        conditionalState,
        factionOn,
        faction,
        buildCfg,
        slots: slots.map((mod) => mod?.uniqueName ?? null),
        ranks,
        slotPols,
        stance: [stanceMod?.uniqueName, stanceRank, stancePol],
        exilus: [hasExilus, exilusMod?.uniqueName, exilusRank, exilusPol],
        arcane: [arcane1?.uniqueName, arcane1Rank, includeArcaneStats],
        warframeArmor,
        warframeMaxEnergy,
        warframeEnergyPercent,
        mode: optimizeMode,
        options: [allowNonMax, onlyOwned, allowCatalyst, allowForma, maxFormaAllowed, optExilus, optArcane],
        targetProfileOverride,
        owned: onlyOwned ? [...ownedSet].sort() : [],
        ownedRanks: onlyOwned ? [ownedModMaxRankByUniqueName, ownedModRankCountsByUniqueName] : {},
        ownedArcanes: onlyOwned ? [...ownedArcaneUniqueNames].sort() : [],
        ownedArcaneRanks: onlyOwned ? ownedArcaneMaxRankByUniqueName : {},
        excluded: [...excluded].sort(),
        candidates: compatMods.map((mod) => [mod.uniqueName, mod.effect]),
    }), [
        weapon, selectedAttackIdx, goal, conditionalState, factionOn, faction, targetProfileOverride, buildCfg,
        slots, ranks, slotPols, stanceMod, stanceRank, stancePol, hasExilus, exilusMod, exilusRank, exilusPol,
        arcane1, arcane1Rank, includeArcaneStats, optimizeMode, allowNonMax, onlyOwned, allowCatalyst,
        warframeArmor, warframeMaxEnergy, warframeEnergyPercent,
        allowForma, maxFormaAllowed, optExilus, optArcane, ownedSet, ownedModMaxRankByUniqueName, ownedModRankCountsByUniqueName,
        ownedArcaneUniqueNames, ownedArcaneMaxRankByUniqueName, excluded, compatMods,
    ]);
    const optimizerInputSignatureRef = useRef(optimizerInputSignature);
    useEffect(() => {
        if (
            optimizing &&
            !optimizerApplyingRef.current &&
            optimizerInputSignatureRef.current !== optimizerInputSignature
        ) cancelOptimization();
        optimizerInputSignatureRef.current = optimizerInputSignature;
    }, [optimizerInputSignature, optimizing, cancelOptimization]);

    // Forma count: count slots whose current polarity differs from weapon default
    const formaCount = useMemo(() => {
        if (!weapon) return 0;
        const defaultMainPolarities = [...weapon.polarities];
        while (defaultMainPolarities.length < SLOT_COUNT) defaultMainPolarities.push("");
        const includesStance = supportsStanceLikeMods(weapon);
        const includesExilus = hasExilus || !!exilusMod;
        const defaults = [
            ...defaultMainPolarities,
            ...(includesStance ? [weapon.stancePolarity ?? ""] : []),
            ...(includesExilus ? [""] : []),
        ];
        const current = [
            ...slotPols,
            ...(includesStance ? [stancePol] : []),
            ...(includesExilus ? [exilusPol] : []),
        ];
        return countPolarityChanges(defaults, current);
    }, [weapon, slotPols, stancePol, exilusPol, hasExilus, exilusMod]);

    const currentBuildExport = useMemo(() => buildExportPayload({
        weapon,
        selectedAttackIdx,
        meleeDpsInputs,
        goal,
        conditionalState,
        targetFaction: factionOn ? faction : null,
        targetProfileOverride,
        targetStatusImmunities,
        buildCfg,
        includeArcaneStats,
        slots,
        ranks,
        slotPols,
        stanceMod,
        stanceRank,
        stancePol,
        formaCount,
        exilusEnabled: hasExilus,
        exilusMod,
        exilusRank,
        exilusPol,
        arcane: arcane1,
        arcaneRank: arcane1Rank,
        warframeArmor,
        warframeMaxEnergy,
        warframeEnergyPercent,
        optimizeMode,
        respectCap,
        allowNonMax,
        onlyOwned,
        factionOn,
        allowCatalyst,
        allowForma,
        maxFormaAllowed,
        optExilus,
        optArcane,
        compatMods,
        weaponArcanes,
        ownedSet,
        ownedModMaxRankByUniqueName,
        ownedModRankCountsByUniqueName,
        ownedModUnknownRankCountsByUniqueName,
        ownedArcaneUniqueNames,
        ownedArcaneMaxRankByUniqueName,
        excluded,
    }), [
        weapon, selectedAttackIdx, goal, conditionalState, factionOn, faction, targetProfileOverride, targetStatusImmunities, meleeDpsInputs, buildCfg, includeArcaneStats, warframeArmor, warframeMaxEnergy, warframeEnergyPercent,
        slots, ranks, slotPols, stanceMod, stanceRank, stancePol, formaCount, hasExilus, exilusMod, exilusRank, exilusPol, arcane1, arcane1Rank,
        optimizeMode, respectCap, allowNonMax, onlyOwned, allowCatalyst, allowForma, maxFormaAllowed, optExilus, optArcane,
        compatMods, weaponArcanes, ownedSet, ownedModMaxRankByUniqueName, ownedModRankCountsByUniqueName,
        ownedModUnknownRankCountsByUniqueName, ownedArcaneUniqueNames, ownedArcaneMaxRankByUniqueName, excluded,
    ]);

    const activeWeaponState = useMemo(() => {
        if (!weapon) return null;
        return applyWeaponConfig(weapon, selectedAttackIdx, buildCfg);
    }, [weapon, selectedAttackIdx, buildCfg]);
    const activeCalcWeapon = activeWeaponState?.selectedWeapon ?? null;
    const phantasmaAltFireModelNote = activeCalcWeapon &&
        (activeCalcWeapon.name === "Phantasma" || activeCalcWeapon.name === "Phantasma Prime") &&
        /^(plasma bomb|cluster bombs)/i.test(activeCalcWeapon.selectedAttackName ?? "")
        ? "The selected row scales linearly from its Wiki baseline at 2 ammo using the chosen charge amount; the charge rate is fixed at 11 ammo/sec and is unaffected by fire-rate mods. Each row represents one part of the attack. Magazine-depletion charge-cost changes and the incremental-charge damage bug are not simulated, and the bomb plus five bomblets, projectile travel, and falloff are not combined. Treat these as single-row proxies."
        : "";
    const activeIncarnonUnsupportedLines = useMemo(
        () => activeWeaponState?.appliedIncarnonOptions.flatMap((option) =>
            option.model.unsupportedLines.map((line) => `${option.name}: ${line}`),
        ) ?? [],
        [activeWeaponState],
    );
    const activeIncarnonHasExpectedHitProcs = activeWeaponState?.activeIncarnonEffects.some(
        (effect) => (effect.nonCriticalHitDamageProcs?.length ?? 0) > 0,
    ) ?? false;
    async function handleCopyBuildExport() {
        if (!currentBuildExportWithScoreContext) return;
        const json = JSON.stringify(currentBuildExportWithScoreContext, null, 2);
        await navigator.clipboard.writeText(json);
        setCopiedExport(true);
        setTimeout(() => setCopiedExport(false), 2000);
    }

    async function handleShareBuildImage() {
        if (!currentBuildExportWithScoreContext || sharingBuildImage) return;
        setSharingBuildImage(true);
        try {
            const blob = await generateBuildShareImage(currentBuildExportWithScoreContext);
            const safeWeapon = currentBuildExportWithScoreContext.weapon.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
            const safeAttack = (currentBuildExportWithScoreContext.weapon.selectedAttack ?? "build")
                .replace(/[^a-z0-9]+/gi, "-")
                .replace(/^-+|-+$/g, "")
                .toLowerCase();
            const fileName = `${safeWeapon || "weapon"}-${safeAttack || "build"}-build.png`;
            const file = new File([blob], fileName, { type: "image/png" });
            const nav = navigator as Navigator & {
                canShare?: (data?: ShareData) => boolean;
            };

            if (nav.share && nav.canShare?.({ files: [file] })) {
                await nav.share({
                    files: [file],
                });
            } else {
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                link.download = fileName;
                document.body.appendChild(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            }

            setSharedBuildImage(true);
            setTimeout(() => setSharedBuildImage(false), 2200);
        } catch (error) {
            console.error(error);
        } finally {
            setSharingBuildImage(false);
        }
    }

    function handleSlotChange(i: number, mod: ModEntry | null) {
        setSlots(p => { const n = [...p]; n[i] = mod; return n; });
        setRanks(p => { const n = [...p]; n[i] = mod ? mod.fusionLimit : 0; return n; });
        setReasoning(null);
        setReasoningMath(null);
        setShowMathWindow(false);
    }

    useEffect(() => {
        if (!weapon || !fixedStanceMod) return;
        if (stanceMod?.uniqueName === fixedStanceMod.uniqueName && stanceRank === fixedStanceMod.fusionLimit) return;
        setStanceMod(fixedStanceMod);
        setStanceRank(fixedStanceMod.fusionLimit);
    }, [weapon, fixedStanceMod, stanceMod, stanceRank]);
    function handleRankChange(i: number, r: number) {
        setRanks(p => { const n = [...p]; n[i] = r; return n; });
        setReasoning(null);
        setReasoningMath(null);
        setShowMathWindow(false);
    }
    function handlePolChange(i: number, p: string)  {
        setSlotPols(p2 => { const n = [...p2]; n[i] = p; return n; });
        setReasoning(null);
        setReasoningMath(null);
        setShowMathWindow(false);
    }
    function handleExilusChange(_: number, m: ModEntry | null) {
        setExilusMod(m); setExilusRank(m ? m.fusionLimit : 0);
        setReasoning(null);
        setReasoningMath(null);
        setShowMathWindow(false);
    }
    function getSlotMod(ref: DragSlotRef | null): ModEntry | null {
        if (!ref) return null;
        return ref.kind === "main" ? slots[ref.index] : exilusMod;
    }
    function getSlotRank(ref: DragSlotRef | null): number {
        if (!ref) return 0;
        return ref.kind === "main" ? (ranks[ref.index] ?? 0) : exilusRank;
    }
    function canPlaceModInSlot(mod: ModEntry | null, kind: DragSlotKind): boolean {
        if (!mod) return true;
        return kind === "main" ? true : !!mod.isExilus;
    }
    function canSwapSlots(source: DragSlotRef | null, target: DragSlotRef | null): boolean {
        if (!source || !target) return false;
        if (source.kind === target.kind && source.index === target.index) return false;
        const sourceMod = getSlotMod(source);
        if (!sourceMod) return false;
        const targetMod = getSlotMod(target);
        return canPlaceModInSlot(sourceMod, target.kind) && canPlaceModInSlot(targetMod, source.kind);
    }
    function handleDropSwap(target: DragSlotRef) {
        if (!draggedSlot || !canSwapSlots(draggedSlot, target)) {
            setDragOverSlot(null);
            setDraggedSlot(null);
            return;
        }

        const source = draggedSlot;
        const sourceMod = getSlotMod(source);
        const targetMod = getSlotMod(target);
        const sourceRank = getSlotRank(source);
        const targetRank = getSlotRank(target);

        if (source.kind === "main" && target.kind === "main") {
            setSlots((prev) => {
                const next = [...prev];
                next[source.index] = targetMod;
                next[target.index] = sourceMod;
                return next;
            });
            setRanks((prev) => {
                const next = [...prev];
                next[source.index] = targetMod ? targetRank : 0;
                next[target.index] = sourceMod ? sourceRank : 0;
                return next;
            });
        } else if (source.kind === "main" && target.kind === "exilus") {
            setSlots((prev) => {
                const next = [...prev];
                next[source.index] = targetMod;
                return next;
            });
            setRanks((prev) => {
                const next = [...prev];
                next[source.index] = targetMod ? targetRank : 0;
                return next;
            });
            setExilusMod(sourceMod);
            setExilusRank(sourceMod ? sourceRank : 0);
        } else if (source.kind === "exilus" && target.kind === "main") {
            setSlots((prev) => {
                const next = [...prev];
                next[target.index] = sourceMod;
                return next;
            });
            setRanks((prev) => {
                const next = [...prev];
                next[target.index] = sourceMod ? sourceRank : 0;
                return next;
            });
            setExilusMod(targetMod);
            setExilusRank(targetMod ? targetRank : 0);
        } else {
            setExilusMod(targetMod);
            setExilusRank(targetMod ? targetRank : 0);
        }

        setReasoning(null);
        setReasoningMath(null);
        setShowMathWindow(false);
        setDragOverSlot(null);
        setDraggedSlot(null);
    }
    function toggleExclude(uniqueName: string) {
        setExcluded(previous => {
            const next = new Set(previous);
            if (next.has(uniqueName)) next.delete(uniqueName);
            else next.add(uniqueName);
            return next;
        });
    }

    const capacityCfg: CapacityConfig = {
        weaponRank: buildCfg.weaponRank, hasCatalyst: buildCfg.hasCatalyst,
        masteryRank: buildCfg.masteryRank, canOverLevel: weapon?.canOverLevel ?? false,
    };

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
    useEffect(() => {
        if (activeFluxOverdriveMaximumOscillatingStatusChancePercent <= 0) return;
        setFluxOverdriveOscillatingStatusChancePercent((current) => normalizeFluxOverdriveOscillatingStatusChancePercent(
            Math.min(current, activeFluxOverdriveMaximumOscillatingStatusChancePercent),
        ));
    }, [activeFluxOverdriveMaximumOscillatingStatusChancePercent]);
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
    const expectedKillRatePerSecond = useMemo(
        () => activeCalcWeapon
            ? estimateGalvanizedPerStatusKillRate(
                activeCalcWeapon,
                activeBuildEffects,
                factionOn ? faction : "",
                targetProfileOverride,
                activeBattacorScoringConditionalState,
                externalStatusTypeCount,
                externalStatusTypes,
                targetStatusImmunities,
            )
            : undefined,
        [activeCalcWeapon, activeBuildEffects, factionOn, faction, targetProfileOverride, activeBattacorScoringConditionalState, externalStatusTypeCount, externalStatusTypes, targetStatusImmunities],
    );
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
    useEffect(() => {
        if (goal === "tennokaiDps" && weapon && !tennokaiGoalAvailable) setGoal("burst");
    }, [goal, weapon, tennokaiGoalAvailable]);
    const vileDischargeGoalAvailable = Boolean(
        activeCalcWeapon?.name === "Embolist" && activeCalcWeapon.selectedAttackName === "Normal Attack",
    );
    useEffect(() => {
        if (goal === "vileDischargeDps" && weapon && !vileDischargeGoalAvailable) setGoal("burst");
    }, [goal, weapon, vileDischargeGoalAvailable]);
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
    const displayedMath = (reasoningContextAtOptimization === currentReasoningContextKey ? reasoningMath : null) ?? currentBuildExportWithScoreContext?.math ?? null;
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
    const activeTargetEncounter = useMemo(() => {
        if (
            !encounterTargetMetrics ||
            activeFiniteAttackModelLimitationBlocksScoring ||
            activeCalcWeapon?.selectedAttackAutoSpoolTimingLimitation
        ) return null;
        const stats = encounterTargetMetrics.modded;
        return simulateExpectedWeaponEncounter({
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
        });
    }, [encounterTargetMetrics, activeCalcWeapon, factionOn, faction, activeTargetAssumptions, targetStatusImmunities, targetProfileOverride, externalStatusTypeCount, externalStatusTypes, targetStartsWithHeat, activeFiniteAttackModelLimitationBlocksScoring]);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [weapon, allSlotsForCap, allPolsForCap, allRanksForCap, buildCfg]);
    const displayedCapacity = useMemo(() => {
        if (!capacity) return null;
        const total = capacity.totalCapacity + capacity.auraGrant;
        const remaining = capacity.remainingCapacity;
        const used = total - remaining;
        return { total, used, remaining, over: capacity.overCapacity };
    }, [capacity]);

    async function handleOptimize() {
        if (!weapon) return;
        if (weapon.name === "Battacor" && weapon.attacks[selectedAttackIdx]?.name === "Secondary Fire") {
            if (goal !== "burst") {
                setOptimizerNotice("Battacor Alt-Fire can be Auto Optimized only for direct single-target Burst. Finite TTK, sustained DPS, and 5s Avg DPS need charge history, which is not modeled.");
                return;
            }
            if (normalizeBattacorAltFireChargeCount(battacorAltFireChargeCount) <= 0) {
                setOptimizerNotice("Enter 1–3 current Battacor Alt-Fire charges before optimizing. Primary-fire kill and charge-refill history are not modeled.");
                return;
            }
        }
        if (goal === "vileDischargeDps" && !vileDischargeGoalAvailable) {
            setOptimizerNotice("Vile Discharge Cycle DPS requires the Embolist Normal Attack profile.");
            return;
        }
        const optimizerTennokaiAttackPair = goal === "tennokaiDps"
            ? findSupportedTennokaiAttackPair(weapon)
            : null;
        if (goal === "tennokaiDps" && !optimizerTennokaiAttackPair) {
            setOptimizerNotice("Tennokai Cycle DPS needs one supported Normal Attack plus a direct Heavy Attack or centered Heavy Slam row.");
            return;
        }
        if (selectedAttackOutOfRange && goal !== "tennokaiDps") {
            setOptimizerNotice("The selected attack misses at the configured distance. Move the target inside its hit limit before optimizing.");
            return;
        }
        if (onlyOwned && ownedSet.size === 0) return;
        const selectedAttackAutoSpoolLimitation = weapon.attacks[selectedAttackIdx]?.autoSpoolTimingLimitation;
        if ((goal === "timeToKill" || goal === "windowDps") && selectedAttackAutoSpoolLimitation) {
            setOptimizerNotice(
                `${goal === "timeToKill" ? "Expected TTK" : "5s Avg DPS"} is unavailable for ${weapon.attacks[selectedAttackIdx]?.name ?? weapon.name}: ` +
                `${selectedAttackAutoSpoolLimitation.reason} Wiki: ${selectedAttackAutoSpoolLimitation.sourceUrl}`,
            );
            return;
        }
        const selectedAttackBurstOnlyLimitation = weapon.attacks[selectedAttackIdx]?.burstOnlyModelLimitation;
        if (selectedAttackBurstOnlyLimitation && goal !== "burst") {
            setOptimizerNotice(
                `${GOAL_OPTIONS.find((option) => option.key === goal)?.label ?? goal} is unavailable for ${weapon.attacks[selectedAttackIdx]?.name ?? weapon.name}: ` +
                `${selectedAttackBurstOnlyLimitation.reason} Wiki: ${selectedAttackBurstOnlyLimitation.sourceUrl}`,
            );
            return;
        }
        const selectedAttackModelLimitation = weapon.attacks[selectedAttackIdx]?.modelLimitation;
        if (selectedAttackModelLimitation && goal !== "tennokaiDps") {
            setOptimizerNotice(
                `Auto Optimize is unavailable for ${weapon.attacks[selectedAttackIdx]?.name ?? weapon.name}: ` +
                `${selectedAttackModelLimitation.reason} Wiki: ${selectedAttackModelLimitation.sourceUrl}`,
            );
            return;
        }
        if (goal === "meleeDps" && (!meleeDpsGoalAvailable || !meleeDpsInputs)) {
            setOptimizerNotice("Select a melee stance with a Wiki Neutral-combo reference to optimize Wiki Stance DPS.");
            return;
        }
        if (useCustomTargetStats && customTargetStats.health + customTargetStats.shields + customTargetStats.overguard <= 0) {
            setOptimizerNotice("Enter a positive Health, Shields, or Overguard value for the custom target.");
            return;
        }
        optimizerCancelledRef.current = false;
        optimizerApplyingRef.current = false;
        optimizerInputSignatureRef.current = optimizerInputSignature;
        setOptimizerNotice(null);
        setOptimizerProgress("Preparing optimizer…");
        setOptimizing(true);
        await new Promise(r => setTimeout(r, 10));
        let activePool: OptimizerWorkerPool | null = null;
        try {
            if (optimizerCancelledRef.current) return;
            const pool = new OptimizerWorkerPool(
                () => new Worker(new URL("../../workers/buildOptimizer.worker.ts", import.meta.url), { type: "module" }),
                getOptimizerWorkerCount(navigator.hardwareConcurrency),
            );
            activePool = pool;
            optimizerPoolRef.current = pool;
            const optimizeInWorker = (
                candidateWeapon: WeaponEntry,
                candidateMods: ModEntry[],
                candidateGoal: OptimizeGoal,
                slotCount: number,
                options: NonNullable<Parameters<typeof optimizeBuild>[4]>,
            ) => {
                const task = {
                    weapon: candidateWeapon,
                    availableMods: candidateMods,
                    goal: candidateGoal,
                    slotCount,
                    options,
                };
                return optimizerResultCacheRef.current!.run(task, () => pool.run(task));
            };
            const fillMode = optimizeMode === "fill";
            const optimizeArcaneForRun = optArcane && (!fillMode || !arcane1);
            const lockedMainSlots = fillMode ? [...slots] : Array(SLOT_COUNT).fill(null);
            const lockedMainRanks = fillMode ? [...ranks] : Array(SLOT_COUNT).fill(undefined);
            const lockedSlotMask = fillMode ? slots.map((mod) => !!mod) : Array(SLOT_COUNT).fill(false);
            const lockedExternalEffects: ModEffect[] = [];
            let lockedArcaneEffect: ModEffect | null = null;
            if (fillMode && hasExilus && exilusMod) {
                lockedExternalEffects.push(exilusMod.effectsByRank[exilusRank] ?? exilusMod.effect);
            }
            if (includeArcaneStats && arcane1 && !optimizeArcaneForRun) {
                const resolved = getArcaneEffectAtRank(arcane1, arcane1Rank, warframeArmor, true, arcaneEnergyContext);
                if (resolved) {
                    lockedArcaneEffect = {
                        ...emptyEffect(),
                        ...resolved,
                        conditionalEffects: [...(resolved.conditionalEffects ?? [])],
                    };
                    lockedExternalEffects.push(lockedArcaneEffect);
                }
            }
            const lockedIncompatibilityGroups = fillMode
                ? new Set(slots.filter((mod): mod is ModEntry => !!mod).map((mod) => mod.incompatibilityGroup))
                : undefined;
            const lockedUniqueNames = fillMode
                ? new Set(slots.filter((mod): mod is ModEntry => !!mod).map((mod) => mod.uniqueName))
                : undefined;
            const availableFormaBudget = allowForma
                ? Math.max(0, maxFormaAllowed - formaCount)
                : maxFormaAllowed;
            const selectedStanceOwnedRanks = stanceMod
                ? Object.entries(ownedModRankCountsByUniqueName[stanceMod.uniqueName] ?? {})
                    .filter(([, count]) => count > 0)
                    .map(([rank]) => Number(rank))
                    .filter(Number.isInteger)
                    .sort((left, right) => left - right)
                : [];
            const selectedStanceOwnedRank = selectedStanceOwnedRanks.includes(stanceRank)
                ? stanceRank
                : selectedStanceOwnedRanks[selectedStanceOwnedRanks.length - 1];
            let optimizerStanceMod = onlyOwned && stanceMod && selectedStanceOwnedRank === undefined ? null : stanceMod;
            let optimizerStanceRank = optimizerStanceMod
                ? onlyOwned ? selectedStanceOwnedRank ?? 0 : stanceRank
                : 0;
            const keepSelectedMeleeStance = Boolean(
                goal === "meleeDps" &&
                optimizerStanceMod &&
                (!onlyOwned || ownedSet.has(optimizerStanceMod.uniqueName)),
            );
            if (supportsStanceLikeMods(weapon)) {
                if ((!fillMode || !optimizerStanceMod) && !keepSelectedMeleeStance) {
                    const stanceCandidates = onlyOwned
                        ? stanceMods.filter((mod) => ownedSet.has(mod.uniqueName) &&
                            Object.values(ownedModRankCountsByUniqueName[mod.uniqueName] ?? {}).some((count) => count > 0))
                        : stanceMods;
                    const candidateStances = goal === "meleeDps"
                        ? stanceCandidates.filter((mod) => !!getWikiMeleeStanceCombo(mod.name))
                        : stanceCandidates;
                    const bestStance = candidateStances.reduce<ModEntry | null>((best, current) => {
                        if (!stancePol) return best;
                        if (!best) return current;
                        const bestDrain = effectiveDrain(best, stancePol, best.fusionLimit);
                        const currentDrain = effectiveDrain(current, stancePol, current.fusionLimit);
                        return currentDrain < bestDrain ? current : best;
                    }, null);
                    optimizerStanceMod = bestStance;
                    optimizerStanceRank = bestStance
                        ? Math.min(bestStance.fusionLimit, ownedModMaxRankByUniqueName[bestStance.uniqueName] ?? bestStance.fusionLimit)
                        : 0;
                }
            }
            const optimizerMeleeStanceCombo = goal === "meleeDps" && optimizerStanceMod
                ? getWikiMeleeStanceCombo(optimizerStanceMod.name) ?? undefined
                : undefined;
            if (goal === "meleeDps" && !optimizerMeleeStanceCombo) {
                setOptimizerNotice("Wiki Stance DPS requires an owned stance with a Wiki Neutral-combo reference.");
                setOptimizerProgress(null);
                return;
            }

            const scoreOptimizerResult = (
                candidateWeapon: WeaponEntry,
                candidateAttackIdx: number,
                candidateResult: ReturnType<typeof optimizeBuild>,
                preEquippedEffects: ModEffect[],
                useFiniteEncounterResult = true,
                meleeStanceCombo?: MeleeAverageDpsParameters,
            ) => {
                return scoreOptimizerResultForConfiguration({
                    weapon: candidateWeapon,
                    result: candidateResult,
                    goal,
                    targetFaction: factionOn ? faction : "",
                    selectedAttackIdx: candidateAttackIdx,
                    targetProfileOverride,
                    conditionalState,
                    preEquippedEffects,
                    includeExilus: optExilus,
                    warframeArmor,
                    warframeMaxEnergy,
                    warframeEnergyPercent,
                    useFiniteEncounterResult,
                    meleeStanceCombo,
                });
            };

            const runOptimizeForConfig = async (
                valenceElement: ValenceElement,
                incarnonCandidate: IncarnonCandidateConfig,
            ) => {
                const attackIdxForObjective = goal === "tennokaiDps"
                    ? optimizerTennokaiAttackPair!.regularAttackIndex
                    : goal === "vileDischargeDps"
                        ? weapon.attacks.findIndex((attack) => attack.name === "Normal Attack")
                        : selectedAttackIdx;
                const candidateCfg: BuildCfg = {
                    ...buildCfg,
                    valenceElement,
                    incarnonUnlockedTier: incarnonCandidate.unlockedTier,
                    incarnonSelectedOptionsByTier: incarnonCandidate.selectedOptionsByTier,
                };
                const weaponState = applyWeaponConfig(weapon, attackIdxForObjective, candidateCfg);
                const weaponForOpt = weaponState.weaponWithIntrinsicOptions;
                const atk = goal === "vileDischargeDps"
                    ? weaponForOpt.attacks[attackIdxForObjective] ?? null
                    : weaponForOpt.attacks.length > 1
                        ? weaponForOpt.attacks[attackIdxForObjective]
                        : null;

                // If allowCatalyst, override capacityCfg to hasCatalyst:true
                const capForOpt = capacityCfg;

                const result = await optimizeInWorker(weaponForOpt, compatMods, goal, SLOT_COUNT, {
                    ownedModUniqueNames:    onlyOwned ? ownedSet : undefined,
                    ownedModMaxRankByUniqueName: onlyOwned ? ownedModMaxRankByUniqueName : undefined,
                    ownedModRankCountsByUniqueName: onlyOwned ? ownedModRankCountsByUniqueName : undefined,
                    ownedArcaneUniqueNames: onlyOwned ? ownedArcaneUniqueNames : undefined,
                    ownedArcaneMaxRankByUniqueName: onlyOwned ? ownedArcaneMaxRankByUniqueName : undefined,
                    excludedModUniqueNames: excluded.size > 0 ? excluded : undefined,
                    allowNonMaxRank:  allowNonMax,
                    targetFaction:    factionOn ? faction : "",
                    targetProfileOverride,
                    capacityConfig:   capForOpt,
                    slotPolarities:   slotPols,
                    defaultSlotPolarities: slotPols,
                    allowCatalyst,
                    allowForma,
                    maxFormaCount: allowForma ? availableFormaBudget : undefined,
                    optimizeExilus:   fillMode ? (optExilus && hasExilus && !exilusMod ? true : optExilus && !hasExilus) : optExilus,
                    exilusPolarity:   exilusPol,
                    optimizeArcane:   optimizeArcaneForRun,
                    arcaneCandidates: optimizeArcaneForRun ? getArcanesForWeapon(weaponForOpt) : [],
                    warframeArmor,
                    warframeMaxEnergy,
                    warframeEnergyPercent,
                    buildForAttack:   atk,
                    conditionalState,
                    meleeStanceCombo: optimizerMeleeStanceCombo,
                    extraCapacitySlots: supportsStanceLikeMods(weapon) && optimizerStanceMod
                        ? [{ mod: optimizerStanceMod, rank: optimizerStanceRank, polarity: stancePol }]
                        : undefined,
                    preEquippedEffects: [...weaponState.activeIncarnonEffects, ...lockedExternalEffects],
                    lockedSlots: fillMode ? lockedMainSlots : undefined,
                    lockedSlotRanks: fillMode ? lockedMainRanks : undefined,
                    lockedSlotMask: fillMode ? lockedSlotMask : undefined,
                    lockedIncompatibilityGroups,
                    lockedUniqueNames,
                });

                const appliedResult = result;
                const appliedCatalyst = buildCfg.hasCatalyst || result.needsCatalyst;
                const baseExtraCapacitySlots = supportsStanceLikeMods(weapon) && optimizerStanceMod
                    ? [{ mod: optimizerStanceMod, rank: optimizerStanceRank, polarity: stancePol }]
                    : undefined;

                return {
                    weaponForOpt,
                    atk,
                    appliedResult,
                    appliedCatalyst,
                    baseExtraCapacitySlots,
                    score: scoreOptimizerResult(weaponForOpt, attackIdxForObjective, appliedResult, [
                        ...weaponState.activeIncarnonEffects,
                        ...lockedExternalEffects,
                    ], true, optimizerMeleeStanceCombo),
                    valenceElement,
                    incarnonSelectedOptionsByTier: incarnonCandidate.selectedOptionsByTier,
                };
            };

            const valenceElementsToTry = weapon.isProgenitorWeapon && buildCfg.valenceBonusPct > 0 && buildCfg.optimizeValenceElement && buildCfg.weaponRank >= 40
                ? VALENCE_ELEMENTS.map((entry) => entry.key)
                : [buildCfg.valenceElement];
            const incarnonCandidates = buildIncarnonCandidateConfigs(
                incarnonRecord,
                buildCfg.incarnonSelectedOptionsByTier,
                buildCfg.optimizeIncarnonSelections,
            );
            const currentIncarnonCandidate: IncarnonCandidateConfig = {
                unlockedTier: getHighestSelectedIncarnonTier(buildCfg.incarnonSelectedOptionsByTier),
                selectedOptionsByTier: { ...buildCfg.incarnonSelectedOptionsByTier },
            };
            const configSignature = (valenceElement: ValenceElement, candidate: IncarnonCandidateConfig) =>
                `${valenceElement}|${Object.entries(candidate.selectedOptionsByTier)
                    .sort(([left], [right]) => Number(left) - Number(right))
                    .map(([tier, option]) => `${tier}:${option}`)
                    .join("|")}`;
            let evaluatedConfigs = 0;
            setOptimizerProgress(`Evaluating ${valenceElementsToTry.length} baseline configuration(s)…`);
            const baselineRuns = await Promise.all(valenceElementsToTry.map(async (candidateElement) => {
                const run = await runOptimizeForConfig(candidateElement, currentIncarnonCandidate);
                evaluatedConfigs += 1;
                setOptimizerProgress(`Evaluated ${evaluatedConfigs} of ${valenceElementsToTry.length} baseline configuration(s)…`);
                return run;
            }));
            if (optimizerCancelledRef.current || optimizerPoolRef.current !== pool) return;

            const isBetterRun = (
                run: Awaited<ReturnType<typeof runOptimizeForConfig>>,
                best: Awaited<ReturnType<typeof runOptimizeForConfig>>,
            ) => goal === "windowDps"
                ? isFiniteObjectiveBetter(goal,
                    { score: run.score, timeToKillSeconds: run.appliedResult.encounterTimeToKillSeconds ?? null },
                    { score: best.score, timeToKillSeconds: best.appliedResult.encounterTimeToKillSeconds ?? null })
                : run.score > best.score;
            let bestRun = baselineRuns.reduce<Awaited<ReturnType<typeof runOptimizeForConfig>> | null>(
                (best, run) => !best || isBetterRun(run, best) ? run : best,
                null,
            );
            if (!bestRun) {
                setOptimizerNotice("No legal build fits the current capacity and locked-slot settings.");
                setOptimizerProgress(null);
                return;
            }

            if (buildCfg.optimizeIncarnonSelections && incarnonCandidates.length > 0) {
                setOptimizerProgress(`Screening ${incarnonCandidates.length * baselineRuns.length} Incarnon paths against the baseline builds…`);
                await new Promise((resolve) => setTimeout(resolve, 0));
                const screenedCandidates: Array<{
                    signature: string;
                    valenceElement: ValenceElement;
                    incarnonCandidate: IncarnonCandidateConfig;
                    score: number;
                    path?: IncarnonCandidateConfig["selectedOptionsByTier"];
                }> = [];

                for (const baselineRun of baselineRuns) {
                    for (const incarnonCandidate of incarnonCandidates) {
                        if (optimizerCancelledRef.current) return;
                        if (configSignature(baselineRun.valenceElement, incarnonCandidate) === configSignature(
                            baselineRun.valenceElement,
                            { unlockedTier: getHighestSelectedIncarnonTier(baselineRun.incarnonSelectedOptionsByTier), selectedOptionsByTier: baselineRun.incarnonSelectedOptionsByTier },
                        )) continue;

                        const candidateCfg: BuildCfg = {
                            ...buildCfg,
                            valenceElement: baselineRun.valenceElement,
                            incarnonUnlockedTier: incarnonCandidate.unlockedTier,
                            incarnonSelectedOptionsByTier: incarnonCandidate.selectedOptionsByTier,
                        };
                        const candidateWeaponState = applyWeaponConfig(weapon, selectedAttackIdx, candidateCfg);
                        screenedCandidates.push({
                            signature: configSignature(baselineRun.valenceElement, incarnonCandidate),
                            valenceElement: baselineRun.valenceElement,
                            incarnonCandidate,
                            path: incarnonCandidate.selectedOptionsByTier,
                            score: scoreOptimizerResult(
                                candidateWeaponState.weaponWithIntrinsicOptions,
                                selectedAttackIdx,
                                baselineRun.appliedResult,
                                [...candidateWeaponState.activeIncarnonEffects, ...lockedExternalEffects],
                                false,
                            ),
                        });
                    }
                }

                const baselineSignatures = baselineRuns.map((run) => configSignature(
                    run.valenceElement,
                    {
                        unlockedTier: getHighestSelectedIncarnonTier(run.incarnonSelectedOptionsByTier),
                        selectedOptionsByTier: run.incarnonSelectedOptionsByTier,
                    },
                ));
                const selectedForRefinement = selectIncarnonSearchShortlist(
                    screenedCandidates,
                    baselineSignatures,
                    INCARNON_PATH_REFINEMENT_LIMIT,
                );

                setOptimizerProgress(`Refining ${selectedForRefinement.length} evolution path(s)…`);
                const refinedRuns = await Promise.all(selectedForRefinement.map(async (candidate) => {
                    const run = await runOptimizeForConfig(candidate.valenceElement, candidate.incarnonCandidate);
                    evaluatedConfigs += 1;
                    setOptimizerProgress(`Evaluated ${evaluatedConfigs} of ${baselineRuns.length + selectedForRefinement.length} configuration(s)…`);
                    return run;
                }));
                if (optimizerCancelledRef.current || optimizerPoolRef.current !== pool) return;
                for (const run of refinedRuns) {
                    if (isBetterRun(run, bestRun)) bestRun = run;
                }
            }
            if (optimizerCancelledRef.current) return;
            if (!bestRun || !bestRun.appliedResult.capacityValid) {
                setOptimizerNotice("No legal build fits the current capacity and locked-slot settings.");
                setOptimizerProgress(null);
                return;
            }
            optimizerApplyingRef.current = true;
            const { weaponForOpt, atk, appliedResult, appliedCatalyst, baseExtraCapacitySlots, valenceElement, incarnonSelectedOptionsByTier } = bestRun;
            if (baseExtraCapacitySlots?.[0]) {
                setStanceMod(baseExtraCapacitySlots[0].mod);
                setStanceRank(baseExtraCapacitySlots[0].rank);
            }
            if (weapon.isProgenitorWeapon && valenceElement !== buildCfg.valenceElement) {
                setBuildCfg(p => ({ ...p, valenceElement }));
            }
            if (incarnonRecord) {
                setBuildCfg(p => ({ ...p, incarnonSelectedOptionsByTier }));
            }

            // Apply exilus mod if optimized
            if (optExilus) {
                setHasExilus(true);
                setExilusMod(appliedResult.exilusMod);
                setExilusRank(appliedResult.exilusMod ? appliedResult.exilusRank : 0);
            } else if (!fillMode || !exilusMod) {
                setHasExilus(false);
                setExilusMod(null);
                setExilusRank(0);
                setExilusPol("");
            }

            const finalSlotsForCap = [...appliedResult.slots, ...(optExilus ? [appliedResult.exilusMod] : [])];
            const finalRanksForCap = [...appliedResult.slotRanks, ...(optExilus ? [appliedResult.exilusMod ? appliedResult.exilusRank : 0] : [])];
            const finalPolsForCap  = [...appliedResult.slotPolarities, ...(optExilus ? [appliedResult.exilusPolarity] : [])];

            if (
                appliedCatalyst ||
                appliedResult.needsCatalyst ||
                (allowCatalyst && shouldAutoInstallCatalyst(capacityCfg, finalPolsForCap, finalSlotsForCap, finalRanksForCap, baseExtraCapacitySlots ?? []))
            ) {
                setBuildCfg(p => ({ ...p, hasCatalyst: true }));
            }

            // The optimizer starts from the polarities already installed on this
            // build. Apply its result directly so a re-optimization never erases
            // existing Forma or silently spends beyond the remaining budget.
            const slotPolsToApply = [...appliedResult.slotPolarities];
            const stancePolToApply = stancePol;
            const exilusPolToApply = appliedResult.exilusMod ? appliedResult.exilusPolarity : exilusPol;

            // Apply mod slots. In fill mode, occupied user slots stay authoritative.
            const nextSlots = (fillMode
                ? appliedResult.slots.map((mod, i) => (lockedSlotMask[i] ? slots[i] : mod))
                : [...appliedResult.slots]) as (ModEntry | null)[];
            const nextRanks = (fillMode
                ? appliedResult.slotRanks.map((rank, i) => (lockedSlotMask[i] ? (ranks[i] ?? 0) : rank))
                : [...appliedResult.slotRanks]) as number[];
            setSlots(nextSlots);
            setRanks(nextRanks);

            // Apply polarity changes from forma optimizer
            if (allowForma) {
                setSlotPols([...slotPolsToApply]);
                setStancePol(stancePolToApply);
                setExilusPol(exilusPolToApply);
            }

            // Apply arcane if optimized
            if (optimizeArcaneForRun && appliedResult.arcane) {
                setArcane1(appliedResult.arcane);
                setArcane1Rank(appliedResult.arcaneRank);
            }

            const optimizedWeaponState = applyWeaponConfig(weapon, selectedAttackIdx, {
                ...buildCfg,
                valenceElement,
                incarnonSelectedOptionsByTier,
            });
            const mathEffects: (ModEffect | null)[] = [
                ...optimizedWeaponState.activeIncarnonEffects,
                ...appliedResult.slots.map((m, i) => {
                if (!m) return null;
                const r = appliedResult.slotRanks[i] ?? m.fusionLimit;
                return m.effectsByRank[r] ?? m.effect;
                }),
            ];
            if (optExilus && appliedResult.exilusMod) {
                mathEffects.push(appliedResult.exilusMod.effectsByRank[appliedResult.exilusRank] ?? appliedResult.exilusMod.effect);
            }
            if (includeArcaneStats && optArcane && appliedResult.arcane) {
                const ae = getArcaneEffectAtRank(appliedResult.arcane, appliedResult.arcaneRank, warframeArmor, true, arcaneEnergyContext);
                if (ae) mathEffects.push({
                    ...emptyEffect(),
                    ...ae,
                    conditionalEffects: [...(ae.conditionalEffects ?? [])],
                });
            }
            const explanationBaseEffects: (ModEffect | null)[] = [
                ...optimizedWeaponState.activeIncarnonEffects,
                ...lockedExternalEffects.filter((effect) => effect !== lockedArcaneEffect),
            ];
            if (optExilus && appliedResult.exilusMod) {
                explanationBaseEffects.push(appliedResult.exilusMod.effectsByRank[appliedResult.exilusRank] ?? appliedResult.exilusMod.effect);
            }
            const explanationArcaneEntry = optimizeArcaneForRun ? appliedResult.arcane : includeArcaneStats ? arcane1 : null;
            const explanationArcaneRank = optimizeArcaneForRun ? appliedResult.arcaneRank : arcane1Rank;
            const explanationArcane = explanationArcaneEntry
                ? getArcaneEffectAtRank(explanationArcaneEntry, explanationArcaneRank, warframeArmor, true, arcaneEnergyContext)
                : null;
            setReasoning(explainBuild(
                weaponForOpt,
                appliedResult.mods,
                appliedResult.ranks,
                goal,
                factionOn ? faction : "",
                atk,
                conditionalState,
                targetProfileOverride,
                {
                    baseEffects: explanationBaseEffects,
                    arcaneEffect: explanationArcane,
                    arcaneName: explanationArcaneEntry?.name,
                    arcaneRank: explanationArcaneEntry ? explanationArcaneRank : undefined,
                    meleeStanceCombo: optimizerMeleeStanceCombo,
                    objectiveEncounter: goal === "timeToKill" && appliedResult.encounterScore !== undefined
                        ? {
                            damagePerSecond: appliedResult.encounterScore,
                            timeToKillSeconds: appliedResult.encounterTimeToKillSeconds ?? null,
                            refined: appliedResult.encounterRefined ?? false,
                            candidatesEvaluated: appliedResult.encounterCandidatesEvaluated ?? 0,
                        }
                        : undefined,
                    fixedWindowObjective: goal === "windowDps" && appliedResult.windowDpsScore !== undefined
                        ? {
                            damage: appliedResult.windowDpsDamage ?? appliedResult.windowDpsScore * FIXED_WINDOW_DPS_SECONDS,
                            damagePerSecond: appliedResult.windowDpsScore,
                            windowSeconds: FIXED_WINDOW_DPS_SECONDS,
                            timeToKillSeconds: appliedResult.encounterTimeToKillSeconds ?? null,
                            refined: appliedResult.encounterRefined ?? false,
                            candidatesEvaluated: appliedResult.encounterCandidatesEvaluated ?? 0,
                        }
                        : undefined,
                },
            ));
            setReasoningContextAtOptimization(currentReasoningContextKey);
            const mathWeapon = makeSelectedAttackWeapon(weaponForOpt, selectedAttackIdx);
            const reasoningKillRate = estimateGalvanizedPerStatusKillRate(
                mathWeapon,
                mathEffects,
                factionOn ? faction : "",
                targetProfileOverride,
                conditionalState,
                externalStatusTypeCount,
                externalStatusTypes,
                targetStatusImmunities,
            );
            setReasoningMath(buildMathBreakdown(
                mathWeapon,
                mathEffects,
                factionOn ? faction : "",
                conditionalState,
                targetProfileOverride,
                meleeDpsInputs,
                reasoningKillRate,
            ));
            setOptimizerProgress(null);
        } catch (error) {
            if (!optimizerCancelledRef.current) {
                setOptimizerNotice(error instanceof Error ? error.message : String(error));
                setOptimizerProgress(null);
            }
        } finally {
            activePool?.dispose();
            if (optimizerPoolRef.current === activePool || !optimizerPoolRef.current) {
                optimizerApplyingRef.current = false;
                optimizerPoolRef.current = null;
                setOptimizing(false);
            }
        }
    }

    function handleLoadBuild(build: SavedBuild) {
        if (!weapon) return;
        const mods = build.slotModUniqueNames.map(un => compatMods.find(m => m.uniqueName === un) ?? null);
        const ns   = [...mods, ...Array(SLOT_COUNT).fill(null)].slice(0, SLOT_COUNT) as (ModEntry | null)[];
        setSlots(ns);
        setRanks(ns.map((m, i) => m ? (build.slotRanks?.[i] ?? m.fusionLimit) : 0));
        setSlotPols([...build.slotPolarities, ...Array(SLOT_COUNT).fill("")].slice(0, SLOT_COUNT));
            setBuildCfg(p => ({
                ...p,
            weaponRank: build.weaponRank,
            hasCatalyst: build.hasCatalyst,
            valenceBonusPct: build.valenceBonusPct ?? p.valenceBonusPct,
            valenceElement: (build.valenceElement as ValenceElement | undefined) ?? p.valenceElement,
            optimizeValenceElement: build.optimizeValenceElement ?? false,
            incarnonUnlockedTier: build.incarnonSelectedOptionsByTier
                ? getHighestSelectedIncarnonTier(build.incarnonSelectedOptionsByTier)
                : (build.incarnonUnlockedTier ?? p.incarnonUnlockedTier),
            incarnonSelectedOptionsByTier: build.incarnonSelectedOptionsByTier ?? p.incarnonSelectedOptionsByTier,
            optimizeIncarnonSelections: build.optimizeIncarnonSelections ?? false,
        }));
        if (build.stanceModUniqueName) {
            const sm = stanceMods.find(m => m.uniqueName === build.stanceModUniqueName) ?? null;
            setStanceMod(sm);
            setStanceRank(sm ? (build.stanceRank ?? sm.fusionLimit) : 0);
        } else {
            setStanceMod(null);
            setStanceRank(0);
        }
        setStancePol(build.stancePol ?? weapon.stancePolarity ?? "");
        setHasExilus(build.hasExilus ?? false);
        if (build.exilusModUniqueName) {
            const em = compatMods.find(m => m.uniqueName === build.exilusModUniqueName) ?? null;
            setExilusMod(em); setExilusRank(em ? (build.exilusRank ?? em.fusionLimit) : 0);
        }
        setExilusPol(build.exilusPol ?? "");
        if (build.arcane1UniqueName) {
            const a = weaponArcanes.find(a => a.uniqueName === build.arcane1UniqueName) ?? null;
            setArcane1(a); setArcane1Rank(build.arcane1Rank ?? 0);
        }
        const plannerConfig = build.plannerConfig;
        // Older or imported builds without planner settings must not inherit a
        // stale external status assumption from the previously loaded build.
        setExternalStatusTypeCount(0);
        setExternalVigilanteSetModCount(0);
        setExternalGladiatorSetModCount(0);
        setExternalNiraSetModCount(0);
        setStrainInfectionCystsAtImpact(0);
        setDreadfulKillshotCurrentHealth(0);
        setNecrophagicVigorHealthDrained(0);
        setFluxOverdriveOscillatingStatusChancePercent(0);
        setBattacorAltFireChargeCount(0);
        setSentientBarrageNextDischargeReady(false);
        setOverpressuredRoundsSpreadMinimumDegrees(undefined);
        setOverpressuredRoundsSpreadMaximumDegrees(undefined);
        setExternalStatusTypes([]);
        setExternalStatusTypesOpen(false);
        setTargetStartsWithHeat(false);
        setExternalHeatElementalDamageBonusPercentInput("0");
        setExternalHeatFactionDamageBonusPercentInput("0");
        setPlayerSlidingAtImpact(false);
        setWarframeArmorInput(readWarframeArmor(build.plannerConfig?.warframeArmor)?.toString() ?? "");
        setWarframeMaxEnergyInput(parseWarframeMaxEnergyInput(build.plannerConfig?.warframeMaxEnergy?.toString() ?? "")?.toString() ?? "");
        setWarframeEnergyPercentInput(parseWarframeEnergyPercentInput(build.plannerConfig?.warframeEnergyPercent?.toString() ?? "")?.toString() ?? "");
        if (plannerConfig) {
            if (plannerConfig.goal === "burst" || plannerConfig.goal === "scaling" || plannerConfig.goal === "timeToKill" || plannerConfig.goal === "windowDps" || plannerConfig.goal === "meleeDps" || plannerConfig.goal === "tennokaiDps" || plannerConfig.goal === "vileDischargeDps") setGoal(plannerConfig.goal);
            const conditionalModes: ConditionalState["mode"][] = ["initial", "realistic", "fullyStacked", "custom"];
            if (plannerConfig.conditionalMode && conditionalModes.includes(plannerConfig.conditionalMode)) {
                setConditionalMode(plannerConfig.conditionalMode);
            }
            if (Number.isFinite(plannerConfig.externalConditionalStacks)) {
                setExternalConditionalStacks(Math.max(0, Math.min(20, plannerConfig.externalConditionalStacks ?? 1)));
            }
            setExternalStatusTypeCount(Number.isFinite(plannerConfig.externalStatusTypeCount)
                ? Math.max(0, Math.min(16, Math.floor(plannerConfig.externalStatusTypeCount ?? 0)))
                : 0);
            setExternalVigilanteSetModCount(Number.isFinite(plannerConfig.externalVigilanteSetModCount)
                ? Math.max(0, Math.min(6, Math.floor(plannerConfig.externalVigilanteSetModCount ?? 0)))
                : 0);
            setExternalGladiatorSetModCount(Number.isFinite(plannerConfig.externalGladiatorSetModCount)
                ? Math.max(0, Math.min(3, Math.floor(plannerConfig.externalGladiatorSetModCount ?? 0)))
                : 0);
            setExternalNiraSetModCount(Number.isFinite(plannerConfig.externalNiraSetModCount)
                ? Math.max(0, Math.min(2, Math.floor(plannerConfig.externalNiraSetModCount ?? 0)))
                : 0);
            setStrainInfectionCystsAtImpact(normalizeStrainInfectionCystCount(plannerConfig.strainInfectionCystsAtImpact));
            setDreadfulKillshotCurrentHealth(normalizeDreadfulKillshotCurrentHealth(plannerConfig.dreadfulKillshotCurrentHealth));
            setNecrophagicVigorHealthDrained(normalizeNecrophagicVigorHealthDrained(plannerConfig.necrophagicVigorHealthDrained));
            setDeadlyManeuversShotsRemaining(normalizeDeadlyManeuversShotsRemaining(plannerConfig.deadlyManeuversShotsRemaining));
            setCriticalPrecisionHeadshotProjectiles(normalizeCriticalPrecisionHeadshotProjectiles(
                plannerConfig.criticalPrecisionHeadshotProjectiles,
            ));
            setUnseenDreadInvisibilityActive(plannerConfig.unseenDreadInvisibilityActive === true);
            setCriticalMutationPriorKills(normalizeCriticalMutationPriorKills(plannerConfig.criticalMutationPriorKills));
            setFluxOverdriveOscillatingStatusChancePercent(normalizeFluxOverdriveOscillatingStatusChancePercent(
                plannerConfig.fluxOverdriveOscillatingStatusChancePercent,
            ));
            setEnergyChannelEnergySpent(normalizeEnergyChannelEnergySpent(plannerConfig.energyChannelEnergySpent));
            setAvengingTruthIncomingDamageBlocked(normalizeAvengingTruthIncomingDamageBlocked(
                plannerConfig.avengingTruthIncomingDamageBlocked,
            ));
            setBattacorAltFireChargeCount(normalizeBattacorAltFireChargeCount(plannerConfig.battacorAltFireChargeCount));
            setSentientBarrageNextDischargeReady(plannerConfig.sentientBarrageNextDischargeReady === true);
            const restoredExternalStatusTypes = normalizeExternalStatusTypes(plannerConfig.externalStatusTypes);
            setExternalStatusTypes(restoredExternalStatusTypes);
            setExternalStatusTypesOpen(restoredExternalStatusTypes.length > 0);
            setTargetStartsWithHeat(plannerConfig.targetStartsWithHeat === true);
            setExternalHeatElementalDamageBonusPercentInput(
                readExternalHeatBonusPercent(plannerConfig.externalHeatElementalDamageBonusPercent).toString(),
            );
            setExternalHeatFactionDamageBonusPercentInput(
                readExternalHeatBonusPercent(plannerConfig.externalHeatFactionDamageBonusPercent).toString(),
            );
            setPlayerSlidingAtImpact(plannerConfig.playerSlidingAtImpact === true && supportsKineticKiller);
            setMeleeComboMultiplier(Number.isFinite(plannerConfig.meleeComboMultiplier)
                ? clampMeleeComboMultiplier(weapon, plannerConfig.meleeComboMultiplier ?? 1)
                : 1);
            setTennokaiRegularHitsBetweenHeavy(Number.isFinite(plannerConfig.tennokaiRegularHitsBetweenHeavy)
                ? Math.max(1, Math.min(20, Math.floor(plannerConfig.tennokaiRegularHitsBetweenHeavy ?? 4)))
                : 4);
            setTennokaiBlockedHitsBetweenHeavy(Number.isFinite(plannerConfig.tennokaiBlockedHitsBetweenHeavy)
                ? Math.max(0, Math.min(20, Math.floor(plannerConfig.tennokaiBlockedHitsBetweenHeavy ?? 0)))
                : 0);
            setStaticDischargeStartingOrder(plannerConfig.staticDischargeStartingOrder === "overheadThenSpin"
                ? "overheadThenSpin"
                : "spinThenOverhead");
            setStaticDischargeFirstAnimationSeconds(normalizeStaticDischargeFirstAnimationSeconds(
                plannerConfig.staticDischargeFirstAnimationSeconds,
            ));
            setPhantasmaChargeAmmo(Number.isFinite(plannerConfig.phantasmaChargeAmmo)
                ? Math.max(2, Math.min(50, Math.round(plannerConfig.phantasmaChargeAmmo ?? 2)))
                : 2);
            setTargetDistanceMeters(Number.isFinite(plannerConfig.targetDistanceMeters)
                ? Math.max(0, plannerConfig.targetDistanceMeters ?? 0)
                : undefined);
            setAttackFalloffDistanceMeters(Number.isFinite(plannerConfig.attackFalloffDistanceMeters)
                ? Math.max(0, plannerConfig.attackFalloffDistanceMeters ?? 0)
                : undefined);
            setTargetRadiusMeters(Number.isFinite(plannerConfig.targetRadiusMeters)
                ? Math.max(0, plannerConfig.targetRadiusMeters ?? 0)
                : undefined);
            setOverpressuredRoundsSpreadMinimumDegrees(Number.isFinite(plannerConfig.overpressuredRoundsSpreadMinimumDegrees)
                ? Math.max(0.1, Math.min(180, plannerConfig.overpressuredRoundsSpreadMinimumDegrees ?? 0.1))
                : undefined);
            setOverpressuredRoundsSpreadMaximumDegrees(Number.isFinite(plannerConfig.overpressuredRoundsSpreadMaximumDegrees)
                ? Math.max(0.1, Math.min(180, plannerConfig.overpressuredRoundsSpreadMaximumDegrees ?? 0.1))
                : undefined);
            const attackIndexByName = plannerConfig.attackName
                ? weapon.attacks.findIndex((attack) => attack.name === plannerConfig.attackName)
                : -1;
            const storedAttackIndex = plannerConfig.attackIndex;
            setSelectedAttackIdx(attackIndexByName >= 0
                ? attackIndexByName
                : Number.isInteger(storedAttackIndex) && (storedAttackIndex ?? -1) >= 0 && (storedAttackIndex ?? 0) < weapon.attacks.length
                    ? storedAttackIndex ?? 0
                    : 0);

            const target = plannerConfig.target;
            setFactionOn(target?.enabled ?? false);
            setFaction(target?.faction || "Grineer");
            setHeadshotRatePercent(Number.isFinite(target?.headshotRatePercent)
                ? Math.max(0, Math.min(100, target?.headshotRatePercent ?? 0))
                : 0);
            setSelectedEnemyProfileId(target?.enemyProfileId && getEnemyProfile(target.enemyProfileId)
                ? target.enemyProfileId
                : "");
            setUseCustomTargetStats(target?.useCustomStats ?? false);
            setIsEximus(target?.isEximus ?? false);
            setBossBlastStackCap(target?.bossBlastStackCap ?? false);
            setPunctureVipStackCap(target?.punctureVipStackCap ?? false);
            setIsSteelPath(target?.isSteelPath ?? false);
            if (target?.baseStats) {
                const safeStat = (value: number, fallback: number) =>
                    Number.isFinite(value) ? Math.max(0, Math.min(1_000_000_000, value)) : fallback;
                setCustomTargetStats({
                    health: safeStat(target.baseStats.health, 25000),
                    shields: safeStat(target.baseStats.shields, 0),
                    overguard: safeStat(target.baseStats.overguard, 0),
                    armor: safeStat(target.baseStats.armor, 2700),
                });
            }
            setScaleCustomTargetByLevel(target?.scaleByLevel ?? false);
            const scalingFactions: EnemyScalingFaction[] = [
                "grineer", "corpus", "infested", "corrupted", "murmur", "sentient", "anarchs", "unaffiliated", "techrot",
            ];
            setEnemyScalingFaction(scalingFactions.includes(target?.scalingFaction as EnemyScalingFaction)
                ? target!.scalingFaction as EnemyScalingFaction
                : "grineer");
            const safeLevel = (value: number, fallback: number) =>
                Number.isFinite(value) ? Math.max(1, Math.min(9999, Math.floor(value))) : fallback;
            setEnemyBaseLevel(safeLevel(target?.baseLevel ?? 1, 1));
            setEnemyCurrentLevel(safeLevel(target?.currentLevel ?? 30, 30));
            setCustomToxinBypassesShields(target?.toxinBypassesShields ?? true);
            setEnemyShieldGateHitMode(target?.enemyShieldGateHitMode === "weakspot" || target?.enemyShieldGateHitMode === "blockedArea"
                ? target.enemyShieldGateHitMode
                : "body");
            const gasNeighborCounts = normalizeElectricGasNeighborCounts(
                target?.nearbyEnemyCount,
                target?.nearbyGasOuterEnemyCount,
            );
            setNearbyEnemyCount(gasNeighborCounts.innerCount);
            setNearbyGasOuterEnemyCount(gasNeighborCounts.outerCount);
            setNearbyBlastEnemyCount(Number.isFinite(target?.nearbyBlastEnemyCount)
                ? Math.max(0, Math.min(20, Math.floor(target?.nearbyBlastEnemyCount ?? 0)))
                : 0);
            setNearbySwipeTargetCount(Number.isFinite(target?.nearbySwipeTargetCount)
                ? Math.max(0, Math.min(4, Math.floor(target?.nearbySwipeTargetCount ?? 0)))
                : 0);
            setNearbyVulcanBlitzEnemyCount(Number.isFinite(target?.nearbyVulcanBlitzEnemyCount)
                ? Math.max(0, Math.min(20, Math.floor(target?.nearbyVulcanBlitzEnemyCount ?? 0)))
                : 0);
            setNearbyVulcanBlitzAverageDistanceMeters(Number.isFinite(target?.nearbyVulcanBlitzAverageDistanceMeters)
                ? Math.max(0, Math.min(6, target?.nearbyVulcanBlitzAverageDistanceMeters ?? 3))
                : 3);
            setNearbyAcidShellsEnemyCount(Number.isFinite(target?.nearbyAcidShellsEnemyCount)
                ? Math.max(0, Math.min(20, Math.floor(target?.nearbyAcidShellsEnemyCount ?? 0)))
                : 0);
            setNearbyAcidShellsAverageDistanceMeters(Number.isFinite(target?.nearbyAcidShellsAverageDistanceMeters)
                ? Math.max(0, Math.min(15, target?.nearbyAcidShellsAverageDistanceMeters ?? 5))
                : 5);
            setNearbyThermomagneticShellsEnemyCount(Number.isFinite(target?.nearbyThermomagneticShellsEnemyCount)
                ? Math.max(0, Math.min(20, Math.floor(target?.nearbyThermomagneticShellsEnemyCount ?? 0)))
                : 0);
            setNearbyThermomagneticShellsAverageDistanceMeters(Number.isFinite(target?.nearbyThermomagneticShellsAverageDistanceMeters)
                ? Math.max(0, Math.min(6, target?.nearbyThermomagneticShellsAverageDistanceMeters ?? 3))
                : 3);
            setNearbyCombustionBeamEnemyCount(Number.isFinite(target?.nearbyCombustionBeamEnemyCount)
                ? Math.max(0, Math.min(20, Math.floor(target?.nearbyCombustionBeamEnemyCount ?? 0)))
                : 0);
            setNearbyCombustionBeamAverageDistanceMeters(Number.isFinite(target?.nearbyCombustionBeamAverageDistanceMeters)
                ? Math.max(0, Math.min(18, target?.nearbyCombustionBeamAverageDistanceMeters ?? 9))
                : 9);
            setTargetStatusImmunities((target?.statusImmunities ?? [])
                .filter((type): type is StatusDamageType =>
                    (STATUS_DAMAGE_TYPES as readonly string[]).includes(type)));

            const options = plannerConfig.optimizerOptions;
            if (options) {
                setAllowNonMax(options.allowNonMax ?? false);
                setOnlyOwned(options.onlyOwned ?? false);
                setAllowCatalyst(options.allowCatalyst ?? false);
                setAllowForma(options.allowForma ?? false);
                setMaxFormaAllowed(Number.isInteger(options.maxFormaAllowed)
                    ? Math.max(1, Math.min(maxOptimizerFormaForWeapon(weapon), options.maxFormaAllowed ?? 1))
                    : maxOptimizerFormaForWeapon(weapon));
                setOptExilus(options.optimizeExilus ?? false);
                setOptArcane(options.optimizeArcane ?? false);
                setExcluded(new Set((options.excludedModUniqueNames ?? []).filter((name) => typeof name === "string")));
            }
        } else {
            // Old saved builds have no target snapshot. Do not accidentally apply
            // whichever experimental target happened to be selected at load time.
            setFactionOn(false);
            setSelectedEnemyProfileId("");
            setHeadshotRatePercent(0);
            setUseCustomTargetStats(false);
            setIsEximus(false);
            setBossBlastStackCap(false);
            setNearbyEnemyCount(0);
            setNearbyGasOuterEnemyCount(0);
            setNearbyBlastEnemyCount(0);
            setNearbySwipeTargetCount(0);
            setNearbyAcidShellsEnemyCount(0);
            setNearbyAcidShellsAverageDistanceMeters(5);
            setNearbyCombustionBeamEnemyCount(0);
            setNearbyCombustionBeamAverageDistanceMeters(9);
            setTargetStatusImmunities([]);
        }
        setTab("build");
    }

    return (
        <div className="space-y-4">
            {/* Tabs */}
            <WorkspaceSegmented className="flex-wrap">
                {(["build","saves","owned","ownedArcanes","exclude"] as const).map(t => (
                    <WorkspaceSegmentedButton key={t} onClick={() => (weapon || t === "build") && setTab(t)}
                        active={tab === t}
                        disabled={!weapon && t !== "build"}
                        className={["rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors",
                            tab === t ? "border-slate-100 bg-slate-100 text-slate-900" : "border-slate-700 bg-slate-950/40 text-slate-400 hover:bg-slate-900",
                            !weapon && t !== "build" ? "opacity-40 cursor-not-allowed" : ""].join(" ")}>
                        {t === "build" ? "Build" : t === "saves" ? "Saved Builds" : t === "owned" ? "Owned Mods" : t === "ownedArcanes" ? "Owned Arcanes" : `Excluded${excluded.size ? ` (${excluded.size})` : ""}`}
                    </WorkspaceSegmentedButton>
                ))}
            </WorkspaceSegmented>

            {weapon && tab === "owned"   && <OwnedModsPanel key={weapon.uniqueName} availableMods={trackableMods} />}
            {weapon && tab === "ownedArcanes" && <OwnedArcanesPanel weapon={weapon} />}
            {weapon && tab === "saves"   && <SavedBuildsPanel weapon={weapon} selectedAttackIdx={selectedAttackIdx}
                scoreUnavailable={activeAttackDpsUnavailable}
                scoreUnavailableReason={activeMetrics?.modded.pelletHitEstimate
                    ? "the comparison panel does not apply the editable target-radius and spread assumptions needed for this single-target pellet estimate."
                    : activeBattacorAltFireSelected && goal !== "burst"
                        ? "Battacor Alt-Fire scoring is limited to direct single-target Burst with a 1–3 current-charge snapshot."
                    : activeCalcWeapon?.selectedAttackModelLimitation?.reason}
                targetHasOverguard={activeTargetAssumptions.overguard > 0}
                availableMods={compatMods} currentSlots={slots} currentRanks={ranks}
                currentPolarities={slotPols} currentCfg={buildCfg}
                stanceMod={stanceMod} stanceRank={stanceRank} stancePol={stancePol}
                exilusMod={exilusMod} exilusPol={exilusPol}
                arcane1={arcane1} arcane1Rank={arcane1Rank}
                targetFaction={factionOn ? faction : ""} conditionalState={conditionalState} targetProfileOverride={targetProfileOverride}
                plannerConfig={savedPlannerConfig}
                hasExilus={hasExilus} onLoad={handleLoadBuild} />}
            {weapon && tab === "exclude" && <ExclusionList allMods={compatMods} excluded={excluded} onToggle={toggleExclude} />}

            {tab === "build" && (
                <>
                            <div className="rounded-[28px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] shadow-[var(--wf-shadow-panel)] overflow-visible">
                                <div className="border-b border-slate-800/80 bg-slate-950/70 px-4 py-3">
                                    <div className="flex flex-wrap items-start gap-3 justify-between">
                                        <div className="min-w-[min(100%,360px)] flex-1">
                                            <div className="text-[11px] uppercase tracking-[0.24em] text-[color:var(--wf-warning)]">Arsenal Modding</div>
                                                <div className="mt-1 flex flex-wrap items-center gap-2">
                                                    <div className="w-[360px] max-w-full">
                                                        <WeaponSelector selected={weapon} onSelect={handleSelectWeapon} />
                                                    </div>
                                                    {weapon && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setBuildCfg(p => ({ ...p, hasCatalyst: !p.hasCatalyst }))}
                                                            className={[
                                                                "rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-wide transition-colors",
                                                                buildCfg.hasCatalyst
                                                                    ? "border-amber-700/60 bg-amber-950/30 text-amber-300"
                                                                    : "border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500 hover:text-slate-100",
                                                            ].join(" ")}
                                                            title="Marks whether this weapon already has an Orokin Catalyst installed."
                                                        >
                                                            Catalyst
                                                        </button>
                                                    )}
                                                {weapon && formaCount > 0 && (
                                                    <span className="rounded-full border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-[10px] uppercase tracking-wide text-slate-300">
                                                        {formaCount} forma
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 justify-end">
                                            <div className="flex flex-wrap gap-1.5">
                                                {GOAL_OPTIONS.filter((option) =>
                                                    (option.key !== "meleeDps" || meleeDpsGoalAvailable) &&
                                                    (option.key !== "tennokaiDps" || tennokaiGoalAvailable) &&
                                                    (option.key !== "vileDischargeDps" || vileDischargeGoalAvailable),
                                                ).map(g => (
                                                    <GoalChip
                                                        key={g.key}
                                                        label={g.label}
                                                        desc={g.desc}
                                                        active={goal === g.key}
                                                        onClick={() => setGoal(g.key)}
                                                    />
                                                ))}
                                            </div>
                                            {(goal === "timeToKill" || goal === "windowDps") && weapon?.attacks[selectedAttackIdx]?.autoSpoolTimingLimitation && (
                                                <p role="note" className="basis-full text-right text-[10px] leading-relaxed text-amber-300">
                                                    Finite timing, Expected TTK, and 5s Avg DPS are unavailable because this attack's full per-shot spool behavior is not modeled. Steady-state stats still use the fully spooled Arsenal rate. {" "}
                                                    <a
                                                        href={weapon?.attacks[selectedAttackIdx]?.autoSpoolTimingLimitation?.sourceUrl}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="underline underline-offset-2"
                                                    >Wiki source</a>
                                                </p>
                                            )}
                                            {weapon?.attacks[selectedAttackIdx]?.modelLimitation && (
                                                <p role="note" className="basis-full text-right text-[10px] leading-relaxed text-amber-300">
                                                    {activePelletHitEstimateEnabled && activeMetrics?.modded.pelletHitEstimate
                                                        ? `Experimental single-target estimate: ${fmt(activeMetrics.modded.pelletHitEstimate.nominalExpectedHits, 2)} expected pellet hits (${fmt(activeMetrics.modded.pelletHitEstimate.minimumExpectedHits, 2)}–${fmt(activeMetrics.modded.pelletHitEstimate.maximumExpectedHits, 2)} across the entered spread endpoints) from ${fmt(activeMetrics.modded.pelletHitEstimate.pelletsFired, 2)} pellets. ${activeOverpressuredBurstSnapshotApplies ? "The user-entered post-Rifle-kill spread snapshot and this rank's sourced Falloff Distance bonus affect one Buckshot event in manual Burst only; the prior Rifle kill, one-shot buff consumption, and repeat-fire timeline are not simulated, and finite TTK / 5s Avg DPS remain unavailable. " : "The midpoint cone drives manual damage/TTK/DPS estimates. "}Target overlap is not calibrated to gameplay. Area coverage remains unscored and Auto Optimize stays unavailable.`
                                                    : `${weapon.attacks[selectedAttackIdx].modelLimitation.reason} Component/source-row statistics below are reference values only; ${activeMetrics?.modded.ammoGateSatisfied === false ? "the magazine gate allows no release, so scored target damage and DPS are zero; finite TTK remains unavailable." : "target damage, DPS, and TTK scores are unavailable for this mode."} ${weapon.attacks[selectedAttackIdx].pelletSpreadCone
                                                            ? activeAccuracyAffectingEffect
                                                                ? "An equipped accuracy-affecting effect disables the experimental pellet estimate. "
                                                                : activeUnsupportedSpreadModifier
                                                                    ? "An equipped spread modifier with unknown numeric behavior disables the experimental pellet estimate. "
                                                                    : "Enter both attack distance and target radius to enable the experimental single-target estimate. "
                                                            : ""}Auto Optimize is unavailable for this mode.`} {" "}
                                                    <a
                                                        href={weapon.attacks[selectedAttackIdx].modelLimitation.sourceUrl}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="underline underline-offset-2"
                                                    >Wiki source</a>
                                                </p>
                                            )}
                                            {weapon?.attacks[selectedAttackIdx]?.ammoGate && activeMetrics && (
                                                <p role={activeMetrics.modded.ammoGateSatisfied ? "note" : "alert"} className={`basis-full text-right text-[10px] leading-relaxed ${activeMetrics.modded.ammoGateSatisfied ? "text-sky-300" : "text-rose-300"}`}>
                                                    {activeMetrics.modded.ammoGateSatisfied
                                                        ? `This attack requires at least ${fmt(weapon.attacks[selectedAttackIdx].ammoGate.minimumMagazineAmmoToFire, 0)} rounds loaded. At ${fmt(activeMetrics.modded.magazineSize, 0)} rounds, it can fire ${fmt(activeMetrics.modded.shotsPerMag, 0)} times before reaching the trigger floor. `
                                                        : `This attack needs at least ${fmt(weapon.attacks[selectedAttackIdx].ammoGate.minimumMagazineAmmoToFire, 0)} rounds loaded to fire, but the current magazine holds ${fmt(activeMetrics.modded.magazineSize, 0)}. No attack is available at this capacity, so target damage and DPS scoring are zero; per-release damage stats remain theoretical. `}Ammo-efficiency effects reduce modeled ammo spent per release; the Wiki does not say whether they also lower this trigger threshold, so the planner keeps the {fmt(weapon.attacks[selectedAttackIdx].ammoGate.minimumMagazineAmmoToFire, 0)}-round gate fixed. {" "}
                                                    <a
                                                        href={weapon.attacks[selectedAttackIdx].ammoGate.sourceUrl}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="underline underline-offset-2"
                                                    >Wiki source</a>
                                                </p>
                                            )}
                                            {weapon?.attacks[selectedAttackIdx]?.scoreBoundaryNote && (
                                                <p role="note" className="basis-full text-left text-[10px] leading-relaxed text-sky-300">
                                                    {weapon.attacks[selectedAttackIdx].scoreBoundaryNote.reason} {" "}
                                                    <a
                                                        href={weapon.attacks[selectedAttackIdx].scoreBoundaryNote.sourceUrl}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="underline underline-offset-2"
                                                    >Wiki source</a>
                                                </p>
                                            )}
                                            {weapon?.attacks[selectedAttackIdx]?.spontaneousSingularityImpact && (
                                                <p role="note" className="basis-full text-left text-[10px] leading-relaxed text-sky-300">
                                                    {activeMetrics?.modded.spontaneousSingularityDamageBonus
                                                        ? `Burst uses +${fmt(activeMetrics.modded.spontaneousSingularityDamageBonus * 100, 0)}% Bonus Damage and assumes ${fmt(activeMetrics.modded.spontaneousSingularityChance * 100, 0)}% of impacts create a singularity instead of exploding, so ${fmt(activeMetrics.modded.spontaneousSingularityExpectedExplosionShare * 100, 0)}% of the Orb Explosion damage is expected. `
                                                        : "Equip Spontaneous Singularity to enable this event row; Auto Optimize can select it from the available mod pool. "}
                                                    {activeBurstOnlyAttackLimitation?.reason} The Damage bonus is treated as additive with ordinary weapon Damage mods. {" "}
                                                    <a href={weapon.attacks[selectedAttackIdx].burstOnlyModelLimitation?.sourceUrl ?? "https://wiki.warframe.com/w/Spontaneous_Singularity"} target="_blank" rel="noreferrer" className="underline underline-offset-2">Wiki source</a>
                                                </p>
                                            )}
                                            <button
                                                onClick={() => setShowOptimizeOptions(v => !v)}
                                                className="rounded-full border border-slate-700 bg-slate-950/70 px-3 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-slate-500 hover:text-slate-100"
                                            >
                                                Options {showOptimizeOptions ? "▴" : "▾"}
                                            </button>
                                            <div className="flex items-stretch overflow-hidden rounded-xl border border-amber-600/60 bg-amber-950/30">
                                                <button
                                                    onClick={optimizing ? cancelOptimization : handleOptimize}
                                                disabled={!optimizing && (!weapon || !!weapon.attacks[selectedAttackIdx]?.modelLimitation || (weapon.attacks[selectedAttackIdx]?.burstOnlyModelLimitation && goal !== "burst") || selectedAttackOutOfRange || (weapon.name === "Battacor" && weapon.attacks[selectedAttackIdx]?.name === "Secondary Fire" && (goal !== "burst" || battacorAltFireChargeCount <= 0)))}
                                                    className={[
                                                        "px-4 py-2 text-sm transition-colors font-semibold disabled:opacity-50",
                                                        optimizing ? "text-rose-300 hover:bg-rose-950/50" : "text-amber-300 hover:bg-amber-900/40",
                                                    ].join(" ")}>
                                                    {optimizing ? "Cancel Optimization" : optimizeMode === "fill" ? "Fill & Optimize" : "Optimize Build"}
                                                </button>
                                                <div className="relative w-10 border-l border-amber-600/40 focus-within:ring-2 focus-within:ring-amber-300/70">
                                                    <select
                                                        value={optimizeMode}
                                                        onChange={(e) => setOptimizeMode(e.target.value as OptimizeMode)}
                                                        disabled={optimizing}
                                                        className="h-full w-full appearance-none bg-transparent text-transparent opacity-0 outline-none"
                                                        aria-label="Optimization mode"
                                                    >
                                                        <option value="optimize" className="bg-slate-950 text-slate-100">Optimize</option>
                                                        <option value="fill" className="bg-slate-950 text-slate-100">Fill & Optimize</option>
                                                    </select>
                                                    <div className="pointer-events-none absolute inset-y-0 right-0 flex w-full items-center justify-center text-amber-200">
                                                        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
                                                            <path d="M5 6.5L8 3.5L11 6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                                            <path d="M5 9.5L8 12.5L11 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                                        </svg>
                                                    </div>
                                                </div>
                                            </div>
                                            <button
                                                onClick={handleCopyBuildExport}
                                                disabled={!currentBuildExport}
                                                className="rounded-full border border-slate-700 bg-slate-950/70 px-3 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-slate-500 hover:text-slate-100 disabled:opacity-50"
                                            >
                                                {copiedExport ? "Copied Build JSON" : "Copy Build JSON"}
                                            </button>
                                            <button
                                                onClick={handleShareBuildImage}
                                                disabled={!currentBuildExport || sharingBuildImage}
                                                className="rounded-full border border-slate-700 bg-slate-950/70 px-3 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-slate-500 hover:text-slate-100 disabled:opacity-50"
                                            >
                                                {sharingBuildImage ? "Generating Image…" : sharedBuildImage ? "Shared Build Image" : "Share Build Image"}
                                            </button>
                                            <button
                                                onClick={() => weapon && resetBuildForWeapon(weapon)}
                                                disabled={!weapon}
                                                className="rounded-full border border-slate-700 bg-slate-950/70 px-3 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-slate-500 hover:text-slate-100 disabled:opacity-50"
                                            >
                                                Reset Build
                                            </button>
                                        </div>
                                    </div>
                                    {(optimizerProgress || optimizerNotice) && (
                                        <div className="mt-2 text-right text-[11px]" role={optimizerNotice ? "alert" : "status"}>
                                            {optimizerNotice
                                                ? <span className="text-amber-300">{optimizerNotice}</span>
                                                : <span className="text-slate-400">{optimizerProgress}</span>}
                                        </div>
                                    )}
                                    {weapon && (
                                        <p role="note" className="mt-2 text-right text-[10px] leading-relaxed text-amber-300">
                                            Vigilante, Gladiator, Sacrificial, Nira's Slam Damage, and supported Strain effects are modeled where triggered. Strain Infection uses the selected active-cyst count for Burst at impact on non-Exalted melee weapons; Strain Fever uses the same snapshot for Helminth Claws. Neither cyst timeline is modeled, and finite or sustained scoring excludes these assumptions. Sacrificial requires both selected melee mods; Nira applies only to melee Slam attacks and adds to Seismic Wave. Other shared set bonuses remain excluded from damage, TTK, and Auto Optimize. Enter distinct Vigilante, Gladiator, or Nira pieces equipped on your Warframe in Optimization options; supported individual stats on selected mods still apply.
                                        </p>
                                    )}
                                    {showOptimizeOptions && (
                                        <div className="mt-3 rounded-2xl border border-slate-800/80 bg-slate-950/30 p-3">
                                            <p className="mb-2 text-[11px] text-slate-400">Capacity is enforced for every optimized build. Catalyst and Forma are included only when their options are enabled.</p>
                                            <div className="mb-3 flex flex-wrap items-center gap-2">
                                                <label htmlFor="conditional-state" className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Conditional effects</label>
                                                <select
                                                    id="conditional-state"
                                                    value={conditionalMode}
                                                    onChange={(event) => setConditionalMode(event.target.value as ConditionalState["mode"])}
                                                    className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                >
                                                    <option value="initial">Initial state</option>
                                                    <option value="realistic">Realistic ramp-up estimate</option>
                                                    <option value="fullyStacked">Fully stacked scenario</option>
                                                    <option value="custom">External stacks</option>
                                                </select>
                                                {weapon?.category === "Primary" && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Additional distinct Vigilante pieces on other gear</span>
                                                            <input
                                                                aria-label="Additional distinct Vigilante set mods on other gear"
                                                                type="number"
                                                                min={0}
                                                                max={6}
                                                                step={1}
                                                                value={externalVigilanteSetModCount}
                                                                onChange={(event) => setExternalVigilanteSetModCount(Math.max(0, Math.min(6, Math.floor(Number(event.target.value) || 0))))}
                                                                className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">Each distinct set piece adds a 5% chance for a landed Primary critical hit to gain one tier, up to 30%. Count pieces equipped on other gear; do not count a duplicate mod identity of one selected in this build.</p>
                                                        <div className="mt-1 flex gap-3 text-[10px]">
                                                            <a href="https://wiki.warframe.com/w/Set_Mod" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki: Set Mods</a>
                                                            <a href="https://wiki.warframe.com/w/Critical_Multiplier" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Critical Multiplier</a>
                                                        </div>
                                                    </div>
                                                )}
                                                {weapon?.category === "Melee" && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Additional distinct Gladiator pieces on your Warframe</span>
                                                            <input
                                                                aria-label="Additional Gladiator set mods on your Warframe"
                                                                type="number"
                                                                min={0}
                                                                max={3}
                                                                step={1}
                                                                value={externalGladiatorSetModCount}
                                                                onChange={(event) => setExternalGladiatorSetModCount(Math.max(0, Math.min(3, Math.floor(Number(event.target.value) || 0))))}
                                                                className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">Each distinct Gladiator piece adds 10% relative melee Critical Chance per combo tier above 1x (110% per piece at 12x). Selected melee mods are counted automatically; count distinct Gladiator mods equipped on your Warframe, up to three.</p>
                                                        <div className="mt-1 flex gap-3 text-[10px]">
                                                            <a href="https://wiki.warframe.com/w/Set_Mod" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki: Set Mods</a>
                                                            <a href="https://wiki.warframe.com/w/Critical_Chance" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Critical Chance</a>
                                                        </div>
                                                    </div>
                                                )}
                                                {((activeCalcWeapon?.category === "Melee" && !activeCalcWeapon.isExalted) ||
                                                    (activeCalcWeapon?.category === "Companion" && activeCalcWeapon.tags.includes("HELMINTH_WEAPON"))) && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Active Strain cysts at impact</span>
                                                            <input
                                                                aria-label="Active Strain cysts at impact"
                                                                type="number"
                                                                min={0}
                                                                max={8}
                                                                step={1}
                                                                value={strainInfectionCystsAtImpact}
                                                                onChange={(event) => setStrainInfectionCystsAtImpact(normalizeStrainInfectionCystCount(Number(event.target.value)))}
                                                                className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            Assumes {strainInfectionCystsAtImpact} active Strain cysts at impact. Strain Infection adds its listed Critical Damage per cyst to non-Exalted melee Burst scoring; Strain Fever adds its listed Damage per cyst to Helminth Claws Burst scoring. The selected count stays static within the calculation. Cyst growth, eruption timing, and average uptime are not modeled; Scaling, sustained and stance-average DPS, direct finite TTK, Expected TTK, and 5s Avg DPS ignore this assumption. The planner follows Strain Fever's rank values and Update 37 correction; the Wiki's +240% note conflicts with the eight-cyst result.
                                                        </p>
                                                        <div className="mt-1 flex gap-3 text-[10px]">
                                                            <a href="https://wiki.warframe.com/w/Strain_Infection" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Strain Infection</a>
                                                            <a href="https://wiki.warframe.com/w/Strain_Fever" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Strain Fever</a>
                                                        </div>
                                                    </div>
                                                )}
                                                {(weapon?.name === "Prova" || weapon?.name === "Prova Vandal") && activeStaticDischargeSelected && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <div className="grid gap-2 sm:grid-cols-2">
                                                            <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                                <span>Static Discharge starting order</span>
                                                                <select
                                                                    aria-label="Static Discharge starting order"
                                                                    value={staticDischargeStartingOrder}
                                                                    onChange={(event) => setStaticDischargeStartingOrder(event.target.value as StaticDischargeStartingOrder)}
                                                                    className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none"
                                                                >
                                                                    <option value="spinThenOverhead">Spin → Overhead</option>
                                                                    <option value="overheadThenSpin">Overhead → Spin</option>
                                                                </select>
                                                            </label>
                                                            <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                                <span>Assumed first animation duration (s)</span>
                                                                <input
                                                                    aria-label="Static Discharge first animation duration seconds"
                                                                    type="number"
                                                                    min={0}
                                                                    max={5}
                                                                    step={0.05}
                                                                    value={staticDischargeFirstAnimationSeconds}
                                                                    onChange={(event) => setStaticDischargeFirstAnimationSeconds(
                                                                        normalizeStaticDischargeFirstAnimationSeconds(Number(event.target.value)),
                                                                    )}
                                                                    className="w-20 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none"
                                                                />
                                                            </label>
                                                        </div>
                                                        {staticDischargeCycle?.supported ? (
                                                            <p className="mt-2 text-[10px] leading-relaxed text-slate-300">
                                                                One cycle estimate: <strong>{fmt(staticDischargeCycle.expectedCycleDamageBeforeTargetDefenses, 1)} expected damage before target defenses</strong> across two Heavy Attack hits, {staticDischargeCycle.pulseCount} first-animation pulse{staticDischargeCycle.pulseCount === 1 ? "" : "s"}, the pattern's follow-up hit, and the Wiki-listed 1 Electricity damage at wind-up. Pulses are counted every 0.2s starting at 0.2s; rank fraction {fmt(staticDischargeCycle.rankDamageFraction * 100, 0)}% scales the Wiki pattern coefficients. Assumes one target within 4m of the player. Animation duration, pulse phase, and using the listed Heavy Attack damage for both direct hits are estimates; target-side status/proc history, armor/resistances, later ticks, and nearby-enemy coverage are not simulated. This manual cycle report is separate from Burst/TTK/DPS and Auto Optimize scoring.
                                                            </p>
                                                        ) : (
                                                            <p className="mt-2 text-[10px] leading-relaxed text-amber-300">
                                                                {staticDischargeCycle?.limitation ?? "Choose a Prova profile and equip Static Discharge to estimate this cycle."}
                                                            </p>
                                                        )}
                                                        <a href="https://wiki.warframe.com/w/Static_Discharge" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Static Discharge</a>
                                                    </div>
                                                )}
                                                {activeCalcWeapon?.name === "Embolist" && activeVileDischargeSelected && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        {vileDischargeTimeline?.supported ? (
                                                            <p className="text-[10px] leading-relaxed text-slate-300">
                                                                Four-cycle estimate: <strong>{fmt(vileDischargeTimeline.averageDamagePerSecond, 1)} applied damage/s</strong> over {fmt(vileDischargeTimeline.elapsedSeconds, 2)}s, with {fmt(vileDischargeTimeline.primaryAttacks, 0)} primary attacks, {fmt(vileDischargeTimeline.dotTicks, 0)} DoT ticks, and {vileDischargeTimeline.targetKills} repeated target defeats. Charge per release: {vileDischargeTimeline.chargePerDischarge.map((charge) => fmt(charge, 0)).join(" / ")}. Direct primary hits and timed DoTs charge the selected rank cap; each release adds a modded 10 Impact contact hit and a separate Toxin explosion{vileDischargeTimeline.nearbyExplosionDamage > 0 ? `, including ${fmt(vileDischargeTimeline.nearbyExplosionDamage, 1)} aggregate damage and ${vileDischargeTimeline.nearbyTargetKills} defeats across configured neighbors` : ""}.
                                                            </p>
                                                        ) : (
                                                            <p className="text-[10px] leading-relaxed text-amber-300">
                                                                {vileDischargeTimeline?.limitation ?? "Select Embolist Normal Attack and equip Vile Discharge to calculate the cycle."}
                                                            </p>
                                                        )}
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            This event estimate assumes release when charge reaches the cap, centers the explosion on the selected target, uses deterministic expected status counts, and caps raw overkill before defenses. It includes reload and the 0.4s base Alt-Fire action lock. Set same-profile neighbor counts in the custom target controls: targets in 0–3m and the 3–6m annulus receive area-uniform average falloff estimates, linearly interpolated from full center damage to 20% at 6m because the Wiki gives only approximate 80% edge falloff. Neighbor kills reset to the entered profile; their damage does not charge Vile Discharge. Exact target positions, falloff curve, stochastic proc histories, changing conditional stacks, and dynamic armor/status defenses are not modeled; this is not finite TTK or 5s DPS.
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Vile_Discharge" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Vile Discharge</a>
                                                    </div>
                                                )}
                                                {activeCalcWeapon?.name === "Basmu" && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Dreadful Killshot current Warframe Health</span>
                                                            <input
                                                                aria-label="Dreadful Killshot current Warframe Health"
                                                                type="number"
                                                                min={0}
                                                                step={1}
                                                                value={dreadfulKillshotCurrentHealth}
                                                                onChange={(event) => setDreadfulKillshotCurrentHealth(normalizeDreadfulKillshotCurrentHealth(Number(event.target.value)))}
                                                                className="w-20 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            Dreadful Killshot uses current Warframe Health, including bonuses. The selected rank adds its listed Damage and Status Chance per 75 Health, rounded down to 20% increments and capped at 360%. This is a static snapshot used only by Burst scoring and Burst Auto Optimize. Health buffs and damage taken are not simulated; Scaling, sustained/stance DPS, finite TTK, Expected TTK, and 5s Avg DPS ignore this input.
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Dreadful_Killshot" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Dreadful Killshot</a>
                                                    </div>
                                                )}
                                                {(activeCalcWeapon?.name === "Hema" || activeCalcWeapon?.name === "Coda Hema") &&
                                                    activeCalcWeapon.selectedAttackIsAreaDamage !== true && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Necrophagic Vigor Health drained by prior reload</span>
                                                            <input
                                                                aria-label="Necrophagic Vigor Health drained by prior reload"
                                                                type="number"
                                                                min={0}
                                                                max={720}
                                                                step={1}
                                                                value={necrophagicVigorHealthDrained}
                                                                onChange={(event) => setNecrophagicVigorHealthDrained(
                                                                    normalizeNecrophagicVigorHealthDrained(Number(event.target.value)),
                                                                )}
                                                                className="w-20 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            Enter the Health actually drained by the assumed prior reload (up to 720). Necrophagic Vigor adds its rank value per 20 Health to Critical Chance and Critical Damage, capped at +360% each. This snapshot applies only to direct Burst scoring and Burst Auto Optimize; magazine refill, reload timing, later Health changes, Scaling, finite TTK, sustained DPS, and 5s DPS are not modeled. It assumes solo/host play; the Wiki reports a client-side bug where the buff may not apply when you are not host.
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Necrophagic_Vigor" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Necrophagic Vigor</a>
                                                    </div>
                                                )}
                                                {(activeCalcWeapon?.name === "Magnus" || activeCalcWeapon?.name === "Magnus Prime") &&
                                                    activeCalcWeapon.selectedAttackIsAreaDamage !== true && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Deadly Maneuvers buffed shots remaining after dodge</span>
                                                            <input
                                                                aria-label="Deadly Maneuvers buffed shots remaining after dodge"
                                                                type="number"
                                                                min={0}
                                                                max={2}
                                                                step={1}
                                                                value={deadlyManeuversShotsRemaining}
                                                                onChange={(event) => setDeadlyManeuversShotsRemaining(normalizeDeadlyManeuversShotsRemaining(Number(event.target.value)))}
                                                                className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            Enter 0–2 remaining shots after a dodge. With the augment equipped, its rank-listed +100% to +400% Critical Chance applies multiplicatively after other bonuses on headshots; Burst averages the next two shots using the configured headshot share. Dodge timing and shot history are not simulated. Scaling, sustained DPS, finite TTK, Expected TTK, and 5s Avg DPS ignore this snapshot.
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Deadly_Maneuvers" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Deadly Maneuvers</a>
                                                    </div>
                                                )}
                                                {activeCalcWeapon && ((activeCalcWeapon.name === "Tiberon" && activeCalcWeapon.trigger === "Burst") ||
                                                    (activeCalcWeapon.name === "Tiberon Prime" && activeCalcWeapon.selectedAttackName === "Burst")) &&
                                                    activeCalcWeapon.trigger === "Burst" && activeCalcWeapon.selectedAttackIsAreaDamage === false && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Critical Precision prior headshot projectiles</span>
                                                            <input
                                                                aria-label="Critical Precision prior headshot projectiles"
                                                                type="number"
                                                                min={0}
                                                                max={200}
                                                                step={1}
                                                                value={criticalPrecisionHeadshotProjectiles}
                                                                onChange={(event) => setCriticalPrecisionHeadshotProjectiles(
                                                                    normalizeCriticalPrecisionHeadshotProjectiles(Number(event.target.value)),
                                                                )}
                                                                className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            Enter 0–200 headshot projectiles recorded before this Burst. With Critical Precision equipped, each adds the selected rank's bonus to base Critical Chance, additively with similar mods and capped at +500%. Missed-burst decay and shot history are not simulated. Only Burst and Burst Auto Optimize use this snapshot; finite TTK and 5s DPS exclude it.
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Critical_Precision" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Critical Precision</a>
                                                    </div>
                                                )}
                                                {activeCalcWeapon?.name === "Dread" && activeCalcWeapon.selectedAttackIsAreaDamage === false && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Assume Dread is invisible</span>
                                                            <input
                                                                aria-label="Assume Dread is invisible for Unseen Dread"
                                                                type="checkbox"
                                                                checked={unseenDreadInvisibilityActive}
                                                                onChange={(event) => setUnseenDreadInvisibilityActive(event.target.checked)}
                                                                className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-sky-500 focus:ring-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            With Unseen Dread equipped, the selected rank adds Critical Damage while Dread is invisible. The Wiki says invisibility from any source qualifies. The 3-enemy trigger and 5-second duration/history are not simulated; this snapshot applies only to direct single-target Burst and Burst Auto Optimize. Area coverage, finite TTK, and 5s DPS exclude it.
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Unseen_Dread" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Unseen Dread</a>
                                                    </div>
                                                )}
                                                {(activeCalcWeapon?.name === "Flux Rifle" || activeCalcWeapon?.name === "Tenet Flux Rifle") &&
                                                    activeFluxOverdriveMaximumOscillatingStatusChancePercent > 0 && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Flux Overdrive oscillating Status Chance snapshot (%)</span>
                                                            <input
                                                                aria-label="Flux Overdrive oscillating Status Chance snapshot percent"
                                                                type="number"
                                                                min={0}
                                                                max={activeFluxOverdriveMaximumOscillatingStatusChancePercent}
                                                                step={0.1}
                                                                value={Math.min(fluxOverdriveOscillatingStatusChancePercent, activeFluxOverdriveMaximumOscillatingStatusChancePercent)}
                                                                onChange={(event) => setFluxOverdriveOscillatingStatusChancePercent(
                                                                    Math.min(
                                                                        activeFluxOverdriveMaximumOscillatingStatusChancePercent,
                                                                        normalizeFluxOverdriveOscillatingStatusChancePercent(Number(event.target.value)),
                                                                    ),
                                                                )}
                                                                className="w-20 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            The selected rank's fixed additive Status Chance always applies. Enter the current 0–{fmt(activeFluxOverdriveMaximumOscillatingStatusChancePercent, 1)}% rank-capped oscillating value to multiply the resulting Status Chance for this direct Burst snapshot. The Wiki's short max-rank description (+150% to +250%) conflicts with its detailed rank table/notes; the planner follows the detailed values. Firing history and average oscillation over finite TTK, sustained DPS, and 5s DPS are not modeled, so those objectives use only the fixed rank bonus. Burst Auto Optimize uses this saved snapshot.
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Flux_Overdrive" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Flux Overdrive</a>
                                                    </div>
                                                )}
                                                {activeCalcWeapon?.category === "Melee" &&
                                                    activeCalcWeapon.selectedAttackIsAreaDamage === false &&
                                                    activeCalcWeapon.multishot === 1 &&
                                                    activeEnergyChannelBonusDamagePerEnergy > 0 && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Energy Channel energy spent before next melee hit</span>
                                                            <input
                                                                aria-label="Energy Channel energy spent before next melee hit"
                                                                type="number"
                                                                min={0}
                                                                max={100}
                                                                step={0.1}
                                                                value={energyChannelEnergySpent}
                                                                onChange={(event) => setEnergyChannelEnergySpent(
                                                                    normalizeEnergyChannelEnergySpent(Number(event.target.value)),
                                                                )}
                                                                className="w-20 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            Enter 0–100 energy spent before the next successful melee strike. The selected rank converts {fmt(activeEnergyChannelBonusDamagePerEnergy * 100, 0)}% per Energy, up to +{fmt(activeEnergyChannelMaximumBonusDamage, 0)} raw bonus damage after the critical multiplier. The Wiki says Elemental Mods amplify it, but this estimate does not apply elemental scaling or target-pool mitigation because its damage type is not assigned. This is one direct, single-target Burst event only. Repeated/multi-hit and area attacks, Scaling, finite TTK, sustained/5-second DPS, and Auto Optimize exclude it.
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Energy_Channel" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Energy Channel</a>
                                                    </div>
                                                )}
                                                {(activeCalcWeapon?.name === "Silva & Aegis" || activeCalcWeapon?.name === "Silva & Aegis Prime") &&
                                                    activeCalcWeapon.selectedAttackName === "Heavy Attack" &&
                                                    activeCalcWeapon.selectedAttackIsAreaDamage === false &&
                                                    activeCalcWeapon.multishot === 1 &&
                                                    activeAvengingTruthDamageAbsorptionFraction > 0 && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Incoming damage blocked before Heavy Attack</span>
                                                            <input
                                                                aria-label="Avenging Truth incoming damage blocked"
                                                                type="number"
                                                                min={0}
                                                                step={1}
                                                                value={avengingTruthIncomingDamageBlocked}
                                                                onChange={(event) => setAvengingTruthIncomingDamageBlocked(
                                                                    normalizeAvengingTruthIncomingDamageBlocked(Number(event.target.value)),
                                                                )}
                                                                className="w-24 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            Enter the incoming damage blocked before this Heavy Attack. Avenging Truth stores {fmt(activeAvengingTruthDamageAbsorptionFraction * 100, 0)}% of that value; the planner shows the raw stored amount separately for this direct single-target Burst snapshot. The Wiki places it after base-damage mods and before elemental bonuses, and says combo multiplies it. Its damage type and target-pool result are not assigned here, so the value does not change the target score, finite TTK, sustained/5-second DPS, or Auto Optimize. The Truth syndicate effect is also not modeled.
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Avenging_Truth" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Avenging Truth</a>
                                                    </div>
                                                )}
                                                {(activeCalcWeapon?.name === "Catabolyst" || activeCalcWeapon?.name === "Coda Catabolyst") &&
                                                    activeCalcWeapon.selectedAttackName === "Primary" &&
                                                    activeCalcWeapon.selectedAttackIsAreaDamage === false && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Critical Mutation prior kills</span>
                                                            <input
                                                                aria-label="Critical Mutation prior kills"
                                                                type="number"
                                                                min={0}
                                                                max={60}
                                                                step={1}
                                                                value={criticalMutationPriorKills}
                                                                onChange={(event) => setCriticalMutationPriorKills(
                                                                    normalizeCriticalMutationPriorKills(Number(event.target.value)),
                                                                )}
                                                                className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            Enter 0–60 kills before this attack. With Critical Mutation equipped, each adds the selected rank's Critical Chance and Critical Damage up to +300% each. This static snapshot applies only to the direct Primary Burst row and Burst Auto Optimize; stack changes, reload grenades, finite TTK, and 5s DPS are not modeled.
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Critical_Mutation" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Critical Mutation</a>
                                                    </div>
                                                )}
                                                {activeCalcWeapon?.name === "Battacor" &&
                                                    activeCalcWeapon.selectedAttackName === "Secondary Fire" &&
                                                    activeCalcWeapon.selectedAttackIsAreaDamage === false && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2">
                                                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                                                            <span>Battacor Alt-Fire charges at impact</span>
                                                            <input
                                                                aria-label="Battacor Alt-Fire charges at impact"
                                                                type="number"
                                                                min={0}
                                                                max={3}
                                                                step={1}
                                                                value={battacorAltFireChargeCount}
                                                                onChange={(event) => setBattacorAltFireChargeCount(
                                                                    normalizeBattacorAltFireChargeCount(Number(event.target.value)),
                                                                )}
                                                                className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                            />
                                                        </label>
                                                        {activeSentientBarrageSelected && (
                                                            <label className="mt-2 flex items-center justify-between gap-2 text-[10px] text-slate-300">
                                                                <span>Sentient Barrage next-discharge bonus ready</span>
                                                                <input
                                                                    aria-label="Sentient Barrage next-discharge bonus ready"
                                                                    type="checkbox"
                                                                    checked={sentientBarrageNextDischargeReady}
                                                                    onChange={(event) => setSentientBarrageNextDischargeReady(event.target.checked)}
                                                                    className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-sky-500 focus:ring-sky-500"
                                                                />
                                                            </label>
                                                        )}
                                                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                                            Enter 0–3 current charges; each stored charge multiplies Alt-Fire damage, and 0 charges means no discharge can fire. With Sentient Barrage equipped, check readiness to apply its selected-rank Critical Chance and Critical Damage bonus and suppress the explosion. This saved snapshot scores direct single-target Burst and Burst Auto Optimize only. Primary-fire kill/refill history, Punch Through, multiple targets, finite TTK, sustained DPS, and 5s DPS are not modeled{activeSentientBarrageSelected ? "; the ready checkbox represents the next-discharge bonus after reaching full charge." : "."}
                                                        </p>
                                                        <a href="https://wiki.warframe.com/w/Battacor" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Battacor</a>
                                                        {activeSentientBarrageSelected && <a href="https://wiki.warframe.com/w/Sentient_Barrage" target="_blank" rel="noreferrer" className="ml-2 mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">Sentient Barrage</a>}
                                                    </div>
                                                )}
                                                {activeCalcWeapon?.category === 'Melee' && activeCalcWeapon.selectedAttackUsesSlamDamageBonus === true && (
                                                    <div className='basis-full rounded-md border border-slate-700/70 bg-slate-950/40 p-2'>
                                                        <label className='flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300'>
                                                            <span>Additional distinct Nira set pieces on your Warframe</span>
                                                            <input
                                                                aria-label='Additional Nira set mods on your Warframe'
                                                                type='number'
                                                                min={0}
                                                                max={2}
                                                                step={1}
                                                                value={externalNiraSetModCount}
                                                                onChange={(event) => setExternalNiraSetModCount(Math.max(0, Math.min(2, Math.floor(Number(event.target.value) || 0))))}
                                                                className='w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500'
                                                            />
                                                        </label>
                                                        <p className='mt-1 text-[10px] leading-relaxed text-slate-500'>Each distinct Nira set piece adds 150% Slam Damage, up to three total pieces. It stacks additively with Seismic Wave and only affects melee slam attacks. Nira's Contempt is counted automatically when equipped on a compatible whip; count Nira's Anguish and Hatred worn on your Warframe.</p>
                                                        <a href='https://wiki.warframe.com/w/Nira%27s_Set' target='_blank' rel='noreferrer' className='mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2'>WARFRAME Wiki: Nira's Set</a>
                                                    </div>
                                                )}
                                                {sentientSurgeRefillPerKill > 0 && (
                                                    <p role="note" className="basis-full text-[10px] leading-relaxed text-slate-400">
                                                        Sentient Surge uses Wiki-backed rank values automatically: this scenario assumes {sentientSurgeActiveTendrils.toFixed(1)} active tendrils (four maximum). Realistic uses a 70%-of-cap estimate. Tendrils reset on reload or an empty magazine; kill cadence and reset timing are not simulated. The {Math.round(sentientSurgeRefillPerKill * 100)}% kill refill comes from reserve ammo, and extra tendril damage against other targets is outside the single-target score.{" "}
                                                        <a href="https://wiki.warframe.com/w/Sentient_Surge" target="_blank" rel="noreferrer" className="underline decoration-slate-600 underline-offset-2 hover:text-slate-200">WARFRAME Wiki: Sentient Surge</a>
                                                    </p>
                                                )}
                                                {(hasActiveProtonJet || hasActiveProtonSnap) && (
                                                    <p role="note" className="basis-full text-[10px] leading-relaxed text-slate-400">
                                                        Proton Jet and Proton Snap use Wiki-backed rank values. Realistic assumes no wall-latch uptime; Fully stacked or Custom with at least one stack assumes the effect is active. {hasActiveProtonSnap ? `Proton Snap requires a ${(activeProtonSnapConditional?.activationDelaySeconds ?? 2).toFixed(0)}-second latch and lasts ${activeProtonSnapConditional?.durationSeconds.toFixed(0) ?? "the selected-rank duration"}; this build holds that state static and does not simulate latch cadence or expiry. ` : ""}
                                                        {hasActiveProtonJet && <a href="https://wiki.warframe.com/w/Proton_Jet" target="_blank" rel="noreferrer" className="underline decoration-slate-600 underline-offset-2 hover:text-slate-200">WARFRAME Wiki: Proton Jet</a>}
                                                        {hasActiveProtonJet && hasActiveProtonSnap ? " · " : ""}
                                                        {hasActiveProtonSnap && <a href="https://wiki.warframe.com/w/Proton_Snap" target="_blank" rel="noreferrer" className="underline decoration-slate-600 underline-offset-2 hover:text-slate-200">WARFRAME Wiki: Proton Snap</a>}
                                                    </p>
                                                )}
                                                {conditionalMode === "custom" && (
                                                    <label className="flex items-center gap-2 text-[10px] text-slate-400">
                                                        <span>Maintained stacks per effect</span>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            max={10}
                                                            step={1}
                                                            value={externalConditionalStacks}
                                                            onChange={(event) => setExternalConditionalStacks(Math.max(0, Math.min(10, Math.floor(Number(event.target.value) || 0))))}
                                                            className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                        />
                                                    </label>
                                                )}
                                                <details
                                                    className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 px-2 py-1.5"
                                                    open={externalStatusTypesOpen}
                                                    onToggle={(event) => {
                                                        const nextOpen = event.currentTarget.open;
                                                        setExternalStatusTypesOpen((current) => current === nextOpen ? current : nextOpen);
                                                    }}
                                                >
                                                    <summary className="cursor-pointer text-[10px] font-medium text-slate-300">
                                                        External status types ({externalStatusTypes.length} selected)
                                                    </summary>
                                                    <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                                                        Assume these named statuses are already active and maintained by allies, abilities, or other sources. Wiki rules are applied automatically: target-immune damage statuses are ignored; Tau counts for Condition Overload and Cedo-style status passives, not Galvanized bonuses; selecting external Tau assumes one maintained stack for Status Chance vulnerability; Lifted and Knockdown cannot coexist. The finite encounter carries expected Tau applications between sequential projectiles as a mean-field estimate. Tau and forced procs are not amplified, and external status stack counts beyond one are not configurable here.
                                                    </p>
                                                    <div className="mt-2 rounded-md border border-slate-800 bg-slate-950/50 p-2">
                                                        <label className="flex items-center gap-2 text-[10px] text-slate-300">
                                                            <input
                                                                aria-label="Target starts with external Heat status"
                                                                type="checkbox"
                                                                checked={targetStartsWithHeat}
                                                                onChange={(event) => setTargetStartsWithHeat(event.target.checked)}
                                                                className="accent-sky-500"
                                                            />
                                                            <span>Target starts with Heat from an external source</span>
                                                        </label>
                                                        {targetStartsWithHeat && (
                                                            <>
                                                                <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                                                                    The current Wiki describes Heat Inherit as a community mechanic and marks this section in progress. Later Heat DoT procs inherit the first source's Heat and faction bonuses; each later proc keeps its own base and Status Damage, and direct hits are unchanged. The external source's own damage and armor-strip history are not simulated; its starting Heat duration is treated as fresh. Leave both bonuses at 0% for a source with neither bonus.
                                                                </p>
                                                                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                                                                    <label className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-2 text-[10px] text-slate-300">
                                                                        <span>First-source Heat bonus (%)</span>
                                                                        <input
                                                                            aria-label="External first Heat source Heat bonus percent"
                                                                            type="number"
                                                                            min={0}
                                                                            max={10_000}
                                                                            step={1}
                                                                            value={externalHeatElementalDamageBonusPercentInput}
                                                                            onChange={(event) => setExternalHeatElementalDamageBonusPercentInput(event.target.value)}
                                                                            onBlur={() => setExternalHeatElementalDamageBonusPercentInput(
                                                                                parseExternalHeatBonusPercentInput(externalHeatElementalDamageBonusPercentInput).toString(),
                                                                            )}
                                                                            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                                        />
                                                                    </label>
                                                                    <label className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-2 text-[10px] text-slate-300">
                                                                        <span>First-source Faction bonus (%)</span>
                                                                        <input
                                                                            aria-label="External first Heat source Faction bonus percent"
                                                                            type="number"
                                                                            min={0}
                                                                            max={10_000}
                                                                            step={1}
                                                                            value={externalHeatFactionDamageBonusPercentInput}
                                                                            onChange={(event) => setExternalHeatFactionDamageBonusPercentInput(event.target.value)}
                                                                            onBlur={() => setExternalHeatFactionDamageBonusPercentInput(
                                                                                parseExternalHeatBonusPercentInput(externalHeatFactionDamageBonusPercentInput).toString(),
                                                                            )}
                                                                            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
                                                                        />
                                                                    </label>
                                                                </div>
                                                                <a href="https://wiki.warframe.com/w/Damage/Heat_Damage" target="_blank" rel="noreferrer" className="mt-1.5 inline-block text-[10px] text-sky-400 underline underline-offset-2">
                                                                    WARFRAME Wiki: Heat Damage and Heat Inherit
                                                                </a>
                                                            </>
                                                        )}
                                                    </div>
                                                    {externalStatusTypeCount > 0 && (
                                                        <div role="note" className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-amber-300/90">
                                                            <span>This saved configuration also has {externalStatusTypeCount} unnamed legacy status type{externalStatusTypeCount === 1 ? "" : "s"}; those count for Condition Overload only and may overlap named types.</span>
                                                            <button
                                                                type="button"
                                                                onClick={() => setExternalStatusTypeCount(0)}
                                                                className="text-amber-200 underline decoration-amber-600/60 underline-offset-2 hover:text-white"
                                                            >
                                                                Clear legacy count
                                                            </button>
                                                        </div>
                                                    )}
                                                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3 xl:grid-cols-4">
                                                        {EXTERNAL_STATUS_TYPE_OPTIONS.map(({ type, label }) => (
                                                            <label key={type} className="flex items-center gap-1.5 text-[10px] text-slate-400">
                                                                <input
                                                                    type="checkbox"
                                                                    aria-label={`External ${label} status active`}
                                                                    checked={externalStatusTypes.includes(type)}
                                                                    onChange={(event) => {
                                                                        setExternalStatusTypes((current) => {
                                                                            const next = new Set(current);
                                                                            if (event.target.checked) {
                                                                                if (type === "lifted") next.delete("knockdown");
                                                                                if (type === "knockdown") next.delete("lifted");
                                                                                next.add(type);
                                                                            } else {
                                                                                next.delete(type);
                                                                            }
                                                                            return normalizeExternalStatusTypes([...next]);
                                                                        });
                                                                    }}
                                                                    className="accent-sky-500"
                                                                />
                                                                <span title={type === "tau"
                                                                    ? "Counts for Condition Overload; excluded from Galvanized Aptitude, Galvanized Savvy, and Galvanized Shot status lists on the current Wiki."
                                                                    : type === "lifted"
                                                                        ? "Counts as a unique status for Condition Overload and Galvanized effects; mutually exclusive with Knockdown."
                                                                        : type === "knockdown"
                                                                            ? "Counts as a unique status for Condition Overload and Galvanized effects; mutually exclusive with Lifted."
                                                                            : undefined}>{label}</span>
                                                            </label>
                                                        ))}
                                                    </div>
                                                    <span className="mt-2 inline-flex flex-wrap gap-x-3 gap-y-1">
                                                        <a href="https://wiki.warframe.com/w/Condition_Overload" target="_blank" rel="noreferrer" className="text-[10px] text-slate-500 underline decoration-slate-700 underline-offset-2 hover:text-slate-300">WARFRAME Wiki: Condition Overload</a>
                                                        <a href="https://wiki.warframe.com/w/Galvanized_Aptitude" target="_blank" rel="noreferrer" className="text-[10px] text-slate-500 underline decoration-slate-700 underline-offset-2 hover:text-slate-300">Galvanized Aptitude</a>
                                                        <a href="https://wiki.warframe.com/w/Status_Effects" target="_blank" rel="noreferrer" className="text-[10px] text-slate-500 underline decoration-slate-700 underline-offset-2 hover:text-slate-300">Status Effects</a>
                                                    </span>
                                                </details>
                                                {weapon && compatMods.some((mod) =>
                                                    mod.path === SPRING_LOADED_BROADHEAD_PATH ||
                                                    mod.effectsByRank.some((effect) => effect.conditionalEffects?.some((conditional) =>
                                                        conditional.trigger === "whileNoEnemyWithinRange",
                                                    )),
                                                ) && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 px-2 py-2">
                                                        <label htmlFor="planner-target-distance" className="grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-2 text-[10px] text-slate-300">
                                                            <span>Target distance (m)</span>
                                                            <input
                                                                id="planner-target-distance"
                                                                aria-label="Target distance in meters"
                                                                type="number"
                                                                min={0}
                                                                step={0.1}
                                                                value={targetDistanceMeters ?? ""}
                                                                onChange={(event) => {
                                                                    const value = event.currentTarget.value;
                                                                    const next = value === "" ? Number.NaN : Number(value);
                                                                    setTargetDistanceMeters(Number.isFinite(next) && next >= 0 ? next : undefined);
                                                                }}
                                                                className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                            />
                                                            <span className="text-slate-500">meters</span>
                                                        </label>
                                                        {compatMods.some((mod) => mod.path === SPRING_LOADED_BROADHEAD_PATH) && (
                                                            <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                                                                Spring-Loaded Broadhead's +40% value and rank-specific range threshold come from the Wiki automatically; the bonus applies to one projectile and its status DoT seed once. An empty distance keeps this condition inactive.
                                                            </p>
                                                        )}
                                                        {compatMods.some((mod) => mod.effectsByRank.some((effect) => effect.conditionalEffects?.some((conditional) => conditional.trigger === "whileNoEnemyWithinRange"))) && (
                                                            <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                                                                Range Advantage's +50% to +300% additive Damage and 10m threshold come from the Wiki automatically. It activates only beyond 10m; the single-target scenario assumes no other nearby enemies are present. An empty distance keeps the condition inactive.
                                                            </p>
                                                        )}
                                                        {compatMods.some((mod) => mod.path === SPRING_LOADED_BROADHEAD_PATH) && (
                                                            <a href="https://wiki.warframe.com/w/Spring-Loaded_Broadhead" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-slate-500 underline decoration-slate-700 underline-offset-2 hover:text-slate-300">
                                                                WARFRAME Wiki: Spring-Loaded Broadhead
                                                            </a>
                                                        )}
                                                        {compatMods.some((mod) => mod.effectsByRank.some((effect) => effect.conditionalEffects?.some((conditional) => conditional.trigger === "whileNoEnemyWithinRange"))) && (
                                                            <a href="https://wiki.warframe.com/w/Range_Advantage" target="_blank" rel="noreferrer" className="mt-1 ml-3 inline-block text-[10px] text-slate-500 underline decoration-slate-700 underline-offset-2 hover:text-slate-300">
                                                                WARFRAME Wiki: Range Advantage
                                                            </a>
                                                        )}
                                                    </div>
                                                )}
                                                {falloffRelevantAttacks.length > 0 && (
                                                    <div className="basis-full rounded-md border border-slate-700/70 bg-slate-950/40 px-2 py-2">
                                                        <label htmlFor="planner-attack-falloff-distance" className="grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-2 text-[10px] text-slate-300">
                                                            <span>{selectedFalloffAttack?.pelletSpreadCone ? "Attack distance / falloff (m)" : "Attack distance (m)"}</span>
                                                            <input
                                                                id="planner-attack-falloff-distance"
                                                                aria-label="Attack distance in meters"
                                                                type="number"
                                                                min={0}
                                                                step={0.1}
                                                                value={attackFalloffDistanceMeters ?? ""}
                                                                onChange={(event) => {
                                                                    const value = event.currentTarget.value;
                                                                    const next = value === "" ? Number.NaN : Number(value);
                                                                    setAttackFalloffDistanceMeters(Number.isFinite(next) && next >= 0 ? next : undefined);
                                                                }}
                                                                className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                            />
                                                            <span className="text-slate-500">meters</span>
                                                        </label>
                                                        <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                                                            Direct attacks use player-to-target distance; area falloff uses distance from the blast center. A linked component attached to a struck enemy uses 0m. Leave blank to assume full damage without evaluating a range cap. Sourced hard caps count farther attacks as misses; unresolved ranges remain informational.
                                                        </p>
                                                        {selectedFalloffAttack?.pelletSpreadCone && (
                                                            <>
                                                                <label htmlFor="planner-target-radius" className="mt-2 grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-2 text-[10px] text-slate-300">
                                                                    <span>Target radius (m)</span>
                                                                    <input
                                                                        id="planner-target-radius"
                                                                        aria-label="Target radius in meters"
                                                                        type="number"
                                                                        min={0.01}
                                                                        step={0.1}
                                                                        value={targetRadiusMeters ?? ""}
                                                                        onChange={(event) => {
                                                                            const value = event.currentTarget.value;
                                                                            const next = value === "" ? Number.NaN : Number(value);
                                                                            setTargetRadiusMeters(Number.isFinite(next) && next > 0 ? next : undefined);
                                                                        }}
                                                                        className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                    />
                                                                    <span className="text-slate-500">meters</span>
                                                                </label>
                                                                <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                                                                    Buckshot estimates one idealized centered pellet plus the remaining pellets sampled uniformly by solid angle inside the Wiki's {selectedFalloffAttack.pelletSpreadCone.minimumSpreadDegrees}°–{selectedFalloffAttack.pelletSpreadCone.maximumSpreadDegrees}° cone. Both radius and distance are required. Accuracy changes and other unsupported spread modifiers disable this estimate; the manual estimate is single-target and never enables Auto Optimize.
                                                                </p>
                                                                {activeOverpressuredRoundsSelected && selectedFalloffAttack.name === "Buckshot" && (
                                                                    <div className="mt-2 rounded border border-amber-900/60 bg-amber-950/20 p-2">
                                                                        <p className="text-[10px] leading-relaxed text-amber-200">
                                                                            Overpressured Rounds does not have a sourced numeric Spread Decrease. Enter the effective spread range you want to assume after a Rifle kill. The selected rank's sourced Falloff Distance bonus is applied to the entered Buckshot target distance for this same one-shot Burst snapshot. The prior kill, one-shot buff consumption, and repeat-fire timeline are not simulated. Finite TTK / 5s Avg DPS remain unavailable.
                                                                        </p>
                                                                        <div className="mt-2 grid grid-cols-2 gap-2">
                                                                            <label className="text-[10px] text-slate-300">
                                                                                <span className="mb-1 block">Post-kill minimum spread (°)</span>
                                                                                <input
                                                                                    aria-label="Overpressured Rounds post-kill minimum spread degrees"
                                                                                    type="number"
                                                                                    min={0.1}
                                                                                    max={180}
                                                                                    step={0.1}
                                                                                    value={overpressuredRoundsSpreadMinimumDegrees ?? ""}
                                                                                    onChange={(event) => {
                                                                                        const value = event.currentTarget.value;
                                                                                        const next = value === "" ? Number.NaN : Number(value);
                                                                                        setOverpressuredRoundsSpreadMinimumDegrees(Number.isFinite(next) && next >= 0.1
                                                                                            ? Math.min(180, next)
                                                                                            : undefined);
                                                                                    }}
                                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                                />
                                                                            </label>
                                                                            <label className="text-[10px] text-slate-300">
                                                                                <span className="mb-1 block">Post-kill maximum spread (°)</span>
                                                                                <input
                                                                                    aria-label="Overpressured Rounds post-kill maximum spread degrees"
                                                                                    type="number"
                                                                                    min={0.1}
                                                                                    max={180}
                                                                                    step={0.1}
                                                                                    value={overpressuredRoundsSpreadMaximumDegrees ?? ""}
                                                                                    onChange={(event) => {
                                                                                        const value = event.currentTarget.value;
                                                                                        const next = value === "" ? Number.NaN : Number(value);
                                                                                        setOverpressuredRoundsSpreadMaximumDegrees(Number.isFinite(next) && next >= 0.1
                                                                                            ? Math.min(180, next)
                                                                                            : undefined);
                                                                                    }}
                                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                                />
                                                                            </label>
                                                                        </div>
                                                                        {overpressuredRoundsSpreadMinimumDegrees !== undefined &&
                                                                            overpressuredRoundsSpreadMaximumDegrees !== undefined &&
                                                                            overpressuredRoundsSpreadMaximumDegrees < overpressuredRoundsSpreadMinimumDegrees && (
                                                                                <p role="alert" className="mt-1 text-[10px] text-rose-300">Maximum spread must be at least the minimum spread.</p>
                                                                            )}
                                                                        <a href="https://wiki.warframe.com/w/Overpressured_Rounds" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Overpressured Rounds</a>
                                                                    </div>
                                                                )}
                                                            </>
                                                        )}
                                                        {mausolonRangeNote && (
                                                            <p role="note" className="mt-1.5 text-[10px] leading-relaxed text-amber-300">
                                                                {mausolonRangeNote}
                                                            </p>
                                                        )}
                                                        {selectedAttackOutOfRange && (
                                                            <p role="status" className="mt-1.5 text-[10px] leading-relaxed text-rose-300">
                                                                This attack is a miss at the entered distance. Auto Optimize is disabled until the target is within range.
                                                            </p>
                                                        )}
                                                        {falloffRelevantAttacks.map((attack) => attack && (
                                                            <p key={attack.name} className="mt-1 text-[10px] leading-relaxed text-slate-400">
                                                                <span className="text-slate-300">{attack.name}:</span>{" "}
                                                                {attack.damageFalloff
                                                                    ? `100% damage through ${attack.damageFalloff.startDistanceMeters}m, then linear falloff to ${Math.round(attack.damageFalloff.minimumDamageMultiplier * 100)}% at ${attack.damageFalloff.endDistanceMeters}m.`
                                                                    : "No direct-damage falloff value is listed for this attack."}
                                                                {attack.maximumRangeMeters !== undefined
                                                                    ? attack.maximumRangeBehavior === "hardHitCap"
                                                                        ? ` Wiki lists a ${attack.maximumRangeMeters}m hit cap; attacks beyond it are misses.`
                                                                        : ` Wiki lists a ${attack.maximumRangeMeters}m range; this profile does not reject hits beyond it.`
                                                                    : ""}
                                                            </p>
                                                        ))}
                                                        {falloffRelevantAttacks.some((attack) => attack?.damageFalloff) &&
                                                            (activeMetrics?.modded.conditionOverloadApplies || (activeMetrics?.modded.directDamagePerStatusBonus ?? 0) > 0) && (
                                                                <p className="mt-1 text-[10px] leading-relaxed text-amber-300">
                                                                    Wiki notes that Condition Overload or Galvanized additive damage can ignore falloff in some damage-bracket combinations; this score applies falloff uniformly.
                                                                </p>
                                                            )}
                                                        {falloffRelevantAttacks.flatMap((attack) => attack?.damageFalloff?.sourceUrl
                                                            ? [attack.damageFalloff.sourceUrl]
                                                            : attack?.maximumRangeSourceUrl ? [attack.maximumRangeSourceUrl] : [],
                                                        ).filter((sourceUrl, index, sources) => sources.indexOf(sourceUrl) === index).map((sourceUrl) => (
                                                            <a key={sourceUrl} href={sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">
                                                                WARFRAME Wiki: weapon data
                                                            </a>
                                                        ))}
                                                        {falloffRelevantAttacks.some((attack) => attack?.maximumRangeBehavior === "hardHitCap") && (
                                                            <span className="mt-1 flex gap-2 text-[10px]">
                                                                <a href="https://wiki.warframe.com/w/Range" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">
                                                                    WARFRAME Wiki: Range
                                                                </a>
                                                                <a href="https://wiki.warframe.com/w/Hitscan" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">
                                                                    Hitscan
                                                                </a>
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                                {supportsKineticKiller && incarnonRecord && (
                                                    <label className="flex items-center gap-2 text-[10px] text-slate-400">
                                                        <input
                                                            aria-label="Player sliding at impact for Furax Kinetic Killer"
                                                            type="checkbox"
                                                            checked={playerSlidingAtImpact}
                                                            onChange={(event) => setPlayerSlidingAtImpact(event.target.checked)}
                                                            className="accent-sky-500"
                                                        />
                                                        <span title="Assume the attack makes contact while you are sliding. Requires Kinetic Killer to be selected; the app holds this condition static for scored attacks.">Sliding at impact (Kinetic Killer)</span>
                                                    </label>
                                                )}
                                                {weapon && usesMeleeDamageModel(weapon.category) && (
                                                    <label className="flex items-center gap-2 text-[10px] text-slate-400">
                                                        <span>Melee combo tier</span>
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            max={maxMeleeComboMultiplier}
                                                            step={1}
                                                            value={meleeComboMultiplier}
                                                            onChange={(event) => setMeleeComboMultiplier(clampMeleeComboMultiplier(weapon, Number(event.target.value) || 1))}
                                                            className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none"
                                                        />
                                                    </label>
                                                )}
                                                {weapon && usesMeleeDamageModel(weapon.category) && activeBuildHasTennokai && (
                                                    <label className="flex items-center gap-2 text-[10px] text-slate-400">
                                                        <span>Normal hits before Heavy Attack</span>
                                                        <input
                                                            aria-label="Normal hits between Tennokai Heavy Attacks"
                                                            type="number"
                                                            min={1}
                                                            max={20}
                                                            step={1}
                                                            value={tennokaiRegularHitsBetweenHeavy}
                                                            onChange={(event) => setTennokaiRegularHitsBetweenHeavy(
                                                                Math.max(1, Math.min(20, Math.floor(Number(event.target.value) || 1))),
                                                            )}
                                                            className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none"
                                                        />
                                                    </label>
                                                )}
                                                {weapon && usesMeleeDamageModel(weapon.category) && activeBuildHasTennokai && (
                                                    <label className="flex items-center gap-2 text-[10px] text-slate-400">
                                                        <span title="Enter successful enemy hits blocked between each Normal/Heavy cycle; each blocked projectile counts. Each adds one base combo point, and Guardian Derision adds its rank chance. Events are evenly spaced and do not create Tennokai opportunities.">Blocked enemy hits per cycle</span>
                                                        <input
                                                            aria-label="Successful enemy hits or projectiles blocked per Tennokai cycle"
                                                            type="number"
                                                            min={0}
                                                            max={20}
                                                            step={1}
                                                            value={tennokaiBlockedHitsBetweenHeavy}
                                                            onChange={(event) => setTennokaiBlockedHitsBetweenHeavy(
                                                                Math.max(0, Math.min(20, Math.floor(Number(event.target.value) || 0))),
                                                            )}
                                                            className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none"
                                                        />
                                                    </label>
                                                )}
                                                <span className="text-[10px] text-slate-500">
                                                    {conditionalMode === "realistic"
                                                        ? "Realistic uses modeled trigger assumptions; ability casts, airborne states, aim-gliding, and invisibility default to zero uptime. Fully stacked or external-stack scenarios can activate them."
                                                        : conditionalMode === "initial"
                                                            ? "No conditional trigger effects are active."
                                                            : conditionalMode === "fullyStacked"
                                                                ? "Assumes every modeled trigger is active at its maximum stacks."
                                                                : "Applies this maintained stack count to each conditional effect. Fixed-window scoring holds it for the full window without simulating how stacks were earned or expired."}
                                                </span>
                                            </div>
                                            {supportsKineticKiller && incarnonRecord && (
                                                <p className="mb-3 text-[10px] text-slate-500">
                                                    Kinetic Killer sets base Critical Damage to 4× for any attack that contacts while sliding. This is a static contact-state assumption, not movement timing; Heavy Slams require sliding immediately before impact and have a narrow timing window. <a href={incarnonRecord.wikiUrl} target="_blank" rel="noreferrer" className="underline decoration-slate-700 underline-offset-2 hover:text-slate-300">WARFRAME Wiki: Furax Incarnon</a>
                                                </p>
                                            )}
                                            {weapon?.hasGaleForceAmmoPassive && (
                                                <p className="mb-3 text-[10px] text-slate-400">
                                                    Gale Force provides Infinite Ammo for 4 seconds after a headshot kill or four headshots in one burst. Its trigger and refresh timing are not simulated. Perigale assumes it is maintained only in Fully stacked or Custom with at least one stack; while active, the build has no reloads or further first-shot Chamber bonus.
                                                </p>
                                            )}
                                            {weapon && usesMeleeDamageModel(weapon.category) && (
                                            <p className="mb-3 text-[10px] text-slate-500">Combo tier is an explicit scenario input (1× by default). Initial state uses static Initial Combo mods and supported weapon passives, and ignores this field. Conditional Initial Combo bonuses apply when their selected state is active. Kill-triggered effects without a mechanic-specific model use shared uptime/stack estimates. Selected heavy attacks multiply damage by the active tier. The stats panel estimates points retained after one attack using equipped Heavy Attack Efficiency (capped at 90%). The separate Tennokai panel shows an expected repeated Normal Attack / Heavy Attack cycle when a Tennokai mod is equipped, with editable regular-hit cadence and optional successful blocked enemy attacks per cycle; the Tennokai Cycle DPS objective uses a bounded four-cycle version of that timeline. Expected TTK and 5s Avg DPS still use their existing single-attack/status encounter models and do not include Tennokai history.</p>
                                            )}
                                            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                                                {([
                                                    { label: "Allow Non-Maxed", active: allowNonMax, set: setAllowNonMax, desc: "Try lower-ranked mods so more fit within capacity." },
                                                    { label: "Owned Only", active: onlyOwned, set: setOnlyOwned, desc: "Only use owned mods at ranks with recorded copies. Copies whose rank is unknown are not used until assigned." },
                                                    { label: "Faction Focus", active: factionOn, set: (active: boolean) => { setFactionOn(active); if (!active) { setUseCustomTargetStats(false); setSelectedEnemyProfileId(""); setIsEximus(false); setBossBlastStackCap(false); setIsSteelPath(false); setNearbyEnemyCount(0); setNearbyGasOuterEnemyCount(0); setNearbyBlastEnemyCount(0); } }, desc: "Apply the selected faction's damage-type modifiers. Choose a sourced enemy profile or enter custom target stats; faction-only pool mixes remain estimates." },
                                                    { label: "Allow Catalyst", active: allowCatalyst, set: setAllowCatalyst, desc: "Assume Orokin Catalyst installed if needed." },
                                                    { label: "Allow Forma", active: allowForma, set: setAllowForma, desc: "Reassign slot polarities to reduce drain." },
                                                    { label: "Optimize Exilus", active: optExilus, set: setOptExilus, desc: "Include the exilus slot in optimization." },
                                                    { label: "Optimize Arcane", active: optArcane, set: setOptArcane, desc: "Choose the best arcane for the build." },
                                                    ...(weapon?.isProgenitorWeapon ? [{
                                                        label: "Optimize Valence Element",
                                                        active: buildCfg.optimizeValenceElement,
                                                        set: (next: boolean) => setBuildCfg(p => ({ ...p, optimizeValenceElement: next })),
                                                        desc: buildCfg.weaponRank >= 40
                                                            ? "Allow the optimizer to choose the best valence element for this max-rank progenitor weapon."
                                                            : "Available once the progenitor weapon reaches rank 40.",
                                                    }] as const : []),
                                                ] as const).map(t => (
                                                    t.label === "Allow Forma" ? (
                                                        <div
                                                            key={t.label}
                                                            title={t.desc}
                                                            onClick={() => t.set(!t.active)}
                                                            className={[
                                                                "cursor-pointer rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors",
                                                                t.active ? "border-sky-700/60 bg-sky-950/20 text-sky-300" : "border-slate-700 bg-slate-900/40 text-slate-500 hover:border-slate-600 hover:text-slate-300",
                                                            ].join(" ")}
                                                        >
                                                            <div className="flex items-center justify-between gap-3">
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        t.set(!t.active);
                                                                    }}
                                                                    className="flex min-w-0 items-center gap-1.5 text-left"
                                                                >
                                                                    <span className={["w-3 h-3 rounded-full border flex items-center justify-center shrink-0",
                                                                        t.active ? "border-sky-400 bg-sky-400" : "border-slate-600"].join(" ")}>
                                                                        {t.active && <span className="text-slate-900 text-[8px]">&#10003;</span>}
                                                                    </span>
                                                                    <span className="font-semibold">{t.label}</span>
                                                                </button>
                                                                {t.active && (
                                                                    <label
                                                                        className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-sky-200/85"
                                                                        onClick={(e) => e.stopPropagation()}
                                                                    >
                                                                        <span>Max:</span>
                                                                        <select
                                                                            value={maxFormaAllowed}
                                                                            onChange={(e) => setMaxFormaAllowed(Math.max(1, Math.min(maxOptimizerForma, Number(e.target.value) || 1)))}
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className="rounded-md border border-sky-700/60 bg-slate-950/85 px-2 py-1 text-[11px] font-semibold text-slate-100 outline-none transition-colors focus:border-sky-500"
                                                                        >
                                                                            {Array.from({ length: maxOptimizerForma }, (_, index) => index + 1).map((count) => (
                                                                                <option key={count} value={count}>
                                                                                    {count}
                                                                                </option>
                                                                            ))}
                                                                        </select>
                                                                    </label>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <button key={t.label} onClick={() => t.set(!t.active)} title={t.desc}
                                                            disabled={t.label === "Optimize Valence Element" && buildCfg.weaponRank < 40}
                                                            className={["rounded-lg border px-2.5 py-1.5 text-[11px] text-left transition-colors",
                                                                t.active ? "border-sky-700/60 bg-sky-950/20 text-sky-300" : "border-slate-700 bg-slate-900/40 text-slate-500 hover:border-slate-600 hover:text-slate-300",
                                                                t.label === "Optimize Valence Element" && buildCfg.weaponRank < 40 ? "opacity-50 cursor-not-allowed" : "",
                                                            ].join(" ")}>
                                                            <div className="flex items-center gap-1.5">
                                                                <span className={["w-3 h-3 rounded-full border flex items-center justify-center shrink-0",
                                                                    t.active ? "border-sky-400 bg-sky-400" : "border-slate-600"].join(" ")}>
                                                                    {t.active && <span className="text-slate-900 text-[8px]">&#10003;</span>}
                                                                </span>
                                                                <span className="font-semibold">{t.label}</span>
                                                            </div>
                                                        </button>
                                                    )
                                                ))}
                                            </div>
                                            <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                                                <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                                                    <div>
                                                        <label className="text-[10px] uppercase tracking-wide text-slate-500 block mb-1.5">Weapon Rank</label>
                                                        <div className="flex items-center gap-2">
                                                            <input type="range" min={0} max={maxWeaponRank(weapon?.canOverLevel ?? false)} value={buildCfg.weaponRank}
                                                                onChange={e => setBuildCfg(p => ({ ...p, weaponRank: +e.target.value }))} className="flex-1 accent-sky-500" />
                                                            <span className="text-sm font-mono text-slate-200 w-7 text-right">{buildCfg.weaponRank}</span>
                                                        </div>
                                                    </div>
                                                    <div>
                                                        <label className="text-[10px] uppercase tracking-wide text-slate-500 block mb-1.5">Mastery Rank</label>
                                                        <div className="flex items-center gap-2">
                                                            <input type="range" min={0} max={40} value={buildCfg.masteryRank}
                                                                onChange={e => setBuildCfg(p => ({ ...p, masteryRank: +e.target.value }))} className="flex-1 accent-sky-500" />
                                                            <span className="text-sm font-mono text-slate-200 w-7 text-right">{buildCfg.masteryRank}</span>
                                                        </div>
                                                    </div>
                                                    {weapon?.isProgenitorWeapon && (
                                                        <>
                                                            <div>
                                                                <label className="text-[10px] uppercase tracking-wide text-slate-500 block mb-1.5">Valence Bonus</label>
                                                                <div className="flex items-center gap-2">
                                                                    <input
                                                                        type="range"
                                                                        min={0}
                                                                        max={60}
                                                                        step={1}
                                                                        value={Math.round(buildCfg.valenceBonusPct * 100)}
                                                                        onChange={e => setBuildCfg(p => ({ ...p, valenceBonusPct: Math.max(0, Math.min(0.6, +e.target.value / 100)) }))}
                                                                        className="flex-1 accent-sky-500"
                                                                    />
                                                                    <span className="text-sm font-mono text-slate-200 w-12 text-right">{Math.round(buildCfg.valenceBonusPct * 100)}%</span>
                                                                </div>
                                                            </div>
                                                            <div>
                                                                <label className="text-[10px] uppercase tracking-wide text-slate-500 block mb-1.5">Valence Element</label>
                                                                <select
                                                                    value={buildCfg.valenceElement}
                                                                    onChange={e => setBuildCfg(p => ({ ...p, valenceElement: e.target.value as ValenceElement }))}
                                                                    className="w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100"
                                                                >
                                                                    {VALENCE_ELEMENTS.map(option => (
                                                                        <option key={option.key} value={option.key}>{option.label}</option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                        </>
                                                    )}
                                                    {incarnonRecord && (
                                                        <div className="md:col-span-3">
                                                            <div className="rounded-[1.35rem] border border-[color:var(--wf-border-accent)] bg-[color:var(--wf-surface-2)] px-4 py-3 shadow-[var(--wf-shadow-panel)]">
                                                                <div className="flex flex-wrap items-center justify-between gap-4">
                                                                    <div>
                                                                        <div className="text-[10px] uppercase tracking-[0.3em] text-[color:var(--wf-accent-text)]">Incarnon Evolution Path</div>
                                                                        <div className="mt-1 text-xs text-slate-400">
                                                                            Choose a path; only modeled effects change stats or optimizer scores. Unmodeled lines are marked in each perk.
                                                                        </div>
                                                                        {incarnonRecord.incarnonAmmoCapacity !== undefined && (
                                                                            <div className="mt-2 text-xs leading-relaxed text-slate-400">
                                                                                Wiki-listed Incarnon capacity: {fmt(incarnonRecord.incarnonAmmoCapacity, 0)} rounds. The encounter uses one full charge, stops firing when it is spent, and resolves status effects already applied. Reversion and charge-building are not simulated.{" "}
                                                                                <a href={incarnonRecord.wikiUrl} target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Wiki source</a>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                    <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
                                                                        {INCARNON_TIER_ORDER.map((tierNumber) => {
                                                                            const tier = incarnonRecord.tiers.find((entry) => entry.tier === tierNumber) ?? null;
                                                                            const selectedOptionId = buildCfg.incarnonSelectedOptionsByTier[tierNumber];
                                                                            const selectedOption = tier?.options.find((option) => option.id === selectedOptionId) ?? null;

                                                                            if (!tier) {
                                                                                return (
                                                                                    <span
                                                                                        key={tierNumber}
                                                                                        className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-800 bg-slate-950/40 text-sm font-semibold tracking-[0.14em] text-slate-600"
                                                                                    >
                                                                                        {INCARNON_TIER_LABELS[tierNumber]}
                                                                                    </span>
                                                                                );
                                                                            }

                                                                            return (
                                                                                <button
                                                                                    key={tierNumber}
                                                                                    type="button"
                                                                                    onClick={() => setIncarnonPickerTier(tierNumber)}
                                                                                    title={selectedOption?.name ?? `Choose Evolution ${INCARNON_TIER_LABELS[tierNumber]}`}
                                                                                    className="group flex items-center gap-2"
                                                                                >
                                                                                    <span
                                                                                        className={[
                                                                                            "relative flex h-10 w-10 items-center justify-center rounded-full border text-sm font-semibold tracking-[0.14em] transition-all duration-200",
                                                                                            selectedOption
                                                                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)] shadow-[0_0_0_1px_var(--wf-selection-border)]"
                                                                                                : "border-[color:var(--wf-border-accent)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] group-hover:border-[color:var(--wf-selection-border)] group-hover:text-[color:var(--wf-accent-text)]",
                                                                                        ].join(" ")}
                                                                                    >
                                                                                        <span className="absolute inset-[5px] rounded-full border border-white/5" />
                                                                                        <span className="relative">{INCARNON_TIER_LABELS[tierNumber]}</span>
                                                                                    </span>
                                                                                </button>
                                                                            );
                                                                        })}
                                                                        <div className="ml-1 rounded-full border border-[color:var(--wf-border-accent)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-[11px] text-[color:var(--wf-accent-text)]">
                                                                            {selectedIncarnonTierCount > 0
                                                                                ? `${selectedIncarnonTierCount} evolution${selectedIncarnonTierCount === 1 ? "" : "s"} active · refine up to 2 paths`
                                                                                : buildCfg.optimizeIncarnonSelections
                                                                                    ? "Search all tiers · refine up to 2 paths"
                                                                                : "No evolutions selected"}
                                                                        </div>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setBuildCfg((p) => ({ ...p, optimizeIncarnonSelections: !p.optimizeIncarnonSelections }))}
                                                                            className={[
                                                                                "rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors",
                                                                                buildCfg.optimizeIncarnonSelections
                                                                                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-info)]",
                                                                            ].join(" ")}
                                                                            title={selectedIncarnonTierCount > 0
                                                                                ? "Score combinations for the selected Incarnon tiers against the current optimized build, then fully optimize up to two promising alternate paths. This shortlist is heuristic, not an exhaustive joint mod-and-evolution search."
                                                                                : "Score all available Incarnon paths against the current optimized build, then fully optimize up to two promising alternate paths. This shortlist is heuristic, not an exhaustive joint mod-and-evolution search."}
                                                                        >
                                                                            Optimize Incarnon Path
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="min-h-[34px] flex items-center justify-start lg:justify-end">
                                                    {weapon?.tags.includes("KAVAT_WEAPON") && (
                                                        <div className="mb-2 space-y-2 rounded-lg border border-sky-900/60 bg-sky-950/20 p-2.5">
                                                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                <label htmlFor="planner-swipe-target-count" className="text-[10px] text-slate-300">
                                                                    Additional same-profile enemies actually hit per Swipe strike
                                                                </label>
                                                                <input
                                                                    id="planner-swipe-target-count"
                                                                    aria-label="Additional same-profile enemies actually hit per Swipe strike"
                                                                    type="number"
                                                                    min={0}
                                                                    max={4}
                                                                    step={1}
                                                                    value={nearbySwipeTargetCount}
                                                                    onChange={(event) => setNearbySwipeTargetCount(Math.max(0, Math.min(4, Math.floor(Number(event.target.value) || 0))))}
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                />
                                                            </div>
                                                            <p className="text-[10px] leading-relaxed text-slate-500">
                                                                Enter neighbors your Kavat actually reaches and hits; the optimizer caps them at Swipe's rank (+1 to +4) and assumes they are within its added 0.5–2m reach. Burst and Scaling use a group estimate with 0.8 follow-through per successive target as a Claws proxy. Target spacing, target selection, and companion movement are not simulated. This does not change single-target stats, TTK, or 5s Avg DPS. Sources: {" "}
                                                                <a href="https://wiki.warframe.com/w/Swipe" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Swipe</a>, {" "}
                                                                <a href="https://wiki.warframe.com/w/Blocking#Follow_Through" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Follow Through</a>.
                                                            </p>
                                                        </div>
                                                    )}
                                                    {weapon?.name === "Jat Kittag" && (
                                                        <div className="mb-2 space-y-2 rounded-lg border border-amber-900/60 bg-amber-950/20 p-2.5">
                                                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                <label htmlFor="planner-vulcan-blitz-neighbor-count" className="text-[10px] text-slate-300">
                                                                    Same-profile neighbors reached by Vulcan Blitz
                                                                </label>
                                                                <input
                                                                    id="planner-vulcan-blitz-neighbor-count"
                                                                    aria-label="Same-profile neighbors reached by Vulcan Blitz"
                                                                    type="number"
                                                                    min={0}
                                                                    max={20}
                                                                    step={1}
                                                                    value={nearbyVulcanBlitzEnemyCount}
                                                                    onChange={(event) => setNearbyVulcanBlitzEnemyCount(Math.max(0, Math.min(20, Math.floor(Number(event.target.value) || 0))))}
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                />
                                                            </div>
                                                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                <label htmlFor="planner-vulcan-blitz-mean-distance" className="text-[10px] text-slate-300">
                                                                    Mean center distance (m)
                                                                </label>
                                                                <input
                                                                    id="planner-vulcan-blitz-mean-distance"
                                                                    aria-label="Vulcan Blitz neighbors' mean center distance in meters"
                                                                    type="number"
                                                                    min={0}
                                                                    max={6}
                                                                    step={0.1}
                                                                    value={nearbyVulcanBlitzAverageDistanceMeters}
                                                                    onChange={(event) => setNearbyVulcanBlitzAverageDistanceMeters(Math.max(0, Math.min(6, Number(event.target.value) || 0)))}
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                />
                                                            </div>
                                                            <p className="text-[10px] leading-relaxed text-slate-500">
                                                                Burst's group damage-rate estimate treats each attack event as a fresh same-profile health-only primary that the average direct Jat Kittag Normal Attack hit kills, then scores one Vulcan Blitz explosion against the entered neighbors. Targets with Shields or Overguard are excluded because this estimate does not sequence those pools or Shield Gate. Enter neighbors with line of sight; their mean distance is used with the selected rank's 1–6m radius and linear falloff. Starting Health stands in for Max Health. Neighbor depletion and explosion kills do not chain; stealth's 8× bonus, Scaling, finite TTK, and 5s Avg DPS are excluded. <a href="https://wiki.warframe.com/w/Vulcan_Blitz" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki: Vulcan Blitz</a>.
                                                            </p>
                                                        </div>
                                                    )}
                                                    {(weapon?.name === "Sobek" || weapon?.name === "Kuva Sobek") && (
                                                        <div className="mb-2 space-y-2 rounded-lg border border-amber-900/60 bg-amber-950/20 p-2.5">
                                                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                <label htmlFor="planner-acid-shells-neighbor-count" className="text-[10px] text-slate-300">
                                                                    Same-profile neighbors reached by Acid Shells
                                                                </label>
                                                                <input
                                                                    id="planner-acid-shells-neighbor-count"
                                                                    aria-label="Same-profile neighbors reached by Acid Shells"
                                                                    type="number"
                                                                    min={0}
                                                                    max={20}
                                                                    step={1}
                                                                    value={nearbyAcidShellsEnemyCount}
                                                                    onChange={(event) => setNearbyAcidShellsEnemyCount(Math.max(0, Math.min(20, Math.floor(Number(event.target.value) || 0))))}
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                />
                                                            </div>
                                                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                <label htmlFor="planner-acid-shells-mean-distance" className="text-[10px] text-slate-300">
                                                                    Mean center distance (m)
                                                                </label>
                                                                <input
                                                                    id="planner-acid-shells-mean-distance"
                                                                    aria-label="Acid Shells neighbors' mean center distance in meters"
                                                                    type="number"
                                                                    min={0}
                                                                    max={15}
                                                                    step={0.1}
                                                                    value={nearbyAcidShellsAverageDistanceMeters}
                                                                    onChange={(event) => setNearbyAcidShellsAverageDistanceMeters(Math.max(0, Math.min(15, Number(event.target.value) || 0)))}
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                />
                                                            </div>
                                                            <p className="text-[10px] leading-relaxed text-slate-500">
                                                                Burst scores this group estimate only when the expected direct Normal Attack hit kills a fresh, health-only primary. It applies the selected rank's flat Corrosive plus Max-Health-scaled Blast to the entered same-profile neighbors, using the Wiki's linear falloff and rank radius; line of sight is assumed. Starting target Health stands in for Max Health; custom Steel Path target Health is divided by 2.5 first. The explosion cannot crit or apply status. Shields, Overguard, neighbor depletion, chained kills, Scaling, finite TTK, and 5s Avg DPS are excluded. <a href="https://wiki.warframe.com/w/Acid_Shells" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki: Acid Shells</a>.
                                                            </p>
                                                        </div>
                                                    )}
                                                    {weapon && ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name) && (
                                                        <div className="mb-2 space-y-2 rounded-lg border border-amber-900/60 bg-amber-950/20 p-2.5">
                                                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                <label htmlFor="planner-thermomagnetic-shells-neighbor-count" className="text-[10px] text-slate-300">
                                                                    Same-profile neighbors reached by Thermagnetic Shells
                                                                </label>
                                                                <input
                                                                    id="planner-thermomagnetic-shells-neighbor-count"
                                                                    aria-label="Same-profile neighbors reached by Thermagnetic Shells"
                                                                    type="number"
                                                                    min={0}
                                                                    max={20}
                                                                    step={1}
                                                                    value={nearbyThermomagneticShellsEnemyCount}
                                                                    onChange={(event) => setNearbyThermomagneticShellsEnemyCount(Math.max(0, Math.min(20, Math.floor(Number(event.target.value) || 0))))}
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                />
                                                            </div>
                                                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                <label htmlFor="planner-thermomagnetic-shells-mean-distance" className="text-[10px] text-slate-300">
                                                                    Mean center distance (m)
                                                                </label>
                                                                <input
                                                                    id="planner-thermomagnetic-shells-mean-distance"
                                                                    aria-label="Thermomagnetic Shells neighbors' mean center distance in meters"
                                                                    type="number"
                                                                    min={0}
                                                                    max={6}
                                                                    step={0.1}
                                                                    value={nearbyThermomagneticShellsAverageDistanceMeters}
                                                                    onChange={(event) => setNearbyThermomagneticShellsAverageDistanceMeters(Math.max(0, Math.min(6, Number(event.target.value) || 0)))}
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                />
                                                            </div>
                                                            <p className="text-[10px] leading-relaxed text-slate-500">
                                                                Burst adds one on-death explosion only when the expected direct Detron Normal Attack hit kills a fresh, health-only primary. It applies the selected rank's Magnetic and Max-Health Blast damage to the entered same-profile neighbors with linear 100%–0% falloff; line of sight is assumed. Starting target Health stands in for Max Health, with Steel Path Health divided by 2.5. Neighbor depletion and explosion kills do not chain. Shields, Overguard, Scaling, finite TTK, and 5s Avg DPS are excluded. <a href="https://wiki.warframe.com/w/Thermagnetic_Shells" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki: Thermagnetic Shells</a>.
                                                            </p>
                                                        </div>
                                                    )}
                                                    {weapon?.tags.includes("BEAM") &&
                                                        activeCalcWeapon?.selectedAttackName === "Normal Attack" &&
                                                        activeCalcWeapon.selectedAttackIsAreaDamage === false && (
                                                        <div className="mb-2 space-y-2 rounded-lg border border-amber-900/60 bg-amber-950/20 p-2.5">
                                                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                <label htmlFor="planner-combustion-beam-neighbor-count" className="text-[10px] text-slate-300">
                                                                    Same-profile neighbors reached by Combustion Beam
                                                                </label>
                                                                <input
                                                                    id="planner-combustion-beam-neighbor-count"
                                                                    aria-label="Same-profile neighbors reached by Combustion Beam"
                                                                    type="number"
                                                                    min={0}
                                                                    max={20}
                                                                    step={1}
                                                                    value={nearbyCombustionBeamEnemyCount}
                                                                    onChange={(event) => setNearbyCombustionBeamEnemyCount(Math.max(0, Math.min(20, Math.floor(Number(event.target.value) || 0))))}
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                />
                                                            </div>
                                                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                <label htmlFor="planner-combustion-beam-mean-distance" className="text-[10px] text-slate-300">
                                                                    Mean center distance (m)
                                                                </label>
                                                                <input
                                                                    id="planner-combustion-beam-mean-distance"
                                                                    aria-label="Combustion Beam neighbors' mean center distance in meters"
                                                                    type="number"
                                                                    min={0}
                                                                    max={18}
                                                                    step={0.1}
                                                                    value={nearbyCombustionBeamAverageDistanceMeters}
                                                                    onChange={(event) => setNearbyCombustionBeamAverageDistanceMeters(Math.max(0, Math.min(18, Number(event.target.value) || 0)))}
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                />
                                                            </div>
                                                            <p className="text-[10px] leading-relaxed text-slate-500">
                                                                Burst scores one Combustion Beam explosion per Normal Attack event only when the expected direct hit kills a fresh, health-only primary. The entered group uses the selected rank's 3–18m radius and linear 100%–0% falloff; line of sight is assumed. The separate Blast hit uses faction damage bonuses only and has no crit or status chance. The Wiki's short death delay is treated as immediate. Shields, Overguard, neighbor depletion, recursive kills, Scaling, finite TTK, and 5s Avg DPS are excluded. <a href="https://wiki.warframe.com/w/Combustion_Beam" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki: Combustion Beam</a>.
                                                            </p>
                                                        </div>
                                                    )}
                                                    {factionOn && (
                                                        <div className="w-full space-y-2">
                                                            <label className="block space-y-1 text-[10px] text-slate-400">
                                                                <span className="block">Named enemy target</span>
                                                                <select
                                                                    aria-label="Named enemy target"
                                                                    value={selectedEnemyProfileId}
                                                                    onChange={(event) => selectEnemyProfile(event.target.value)}
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
                                                                >
                                                                    <option value="">Use faction estimate or custom stats</option>
                                                                    {ENEMY_PROFILES.map((profile) => (
                                                                        <option key={profile.id} value={profile.id}>
                                                                            {profile.name} · {profile.faction} · base level {profile.baseLevel}
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                            </label>
                                                            <div className="flex flex-wrap gap-1.5">
                                                                {FACTIONS.map(f => (
                                                                    <button key={f.value} onClick={() => { setFaction(f.value); setSelectedEnemyProfileId(""); }}
                                                                        className={["rounded-full px-2.5 py-1 text-[10px] border transition-colors",
                                                                            faction === f.value ? "bg-[color:var(--wf-warning-soft)] border-[color:var(--wf-warning)] text-[color:var(--wf-warning)]" : "border-slate-700 text-slate-400 hover:border-slate-600"].join(" ")}>
                                                                        {f.label}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                            <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                                                                <div className="flex items-center justify-between gap-3">
                                                                    <label htmlFor="planner-headshot-rate" className="text-[10px] text-slate-300">
                                                                        Assumed headshot hit share
                                                                    </label>
                                                                    <span className="font-mono text-[10px] text-slate-200">{headshotRatePercent}%</span>
                                                                </div>
                                                                <input
                                                                    id="planner-headshot-rate"
                                                                    aria-label="Assumed headshot hit share"
                                                                    type="range"
                                                                    min={0}
                                                                    max={100}
                                                                    step={1}
                                                                    value={headshotRatePercent}
                                                                    onChange={(event) => setHeadshotRatePercent(Math.max(0, Math.min(100, Math.round(Number(event.target.value) || 0))))}
                                                                    className="w-full accent-sky-400"
                                                                />
                                                                <p className="text-[10px] leading-relaxed text-slate-500">
                                                                    Tenno-Hub fills the selected target's headshot multiplier and critical-headshot rule from the WARFRAME Wiki; this control is only your estimated headshot share. Area/radial attacks do not headshot. General faction values are typical estimates, while a named enemy uses its listed hit location. Weak-point damage and Critical Chance bonuses apply to the configured headshot share only when the selected profile marks its head as a weak point; non-head weakpoints are not modeled. Sources: {" "}
                                                                    <a href="https://wiki.warframe.com/w/Enemy_Body_Parts" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Enemy Body Parts</a>, {" "}
                                                                    <a href="https://wiki.warframe.com/w/Damage/Calculation" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Damage Calculation</a>, {" "}
                                                                    <a href="https://wiki.warframe.com/w/Critical_Multiplier" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Critical Multiplier</a>, {" "}
                                                                    <a href="https://wiki.warframe.com/w/Meticulous_Aim" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Meticulous Aim</a>.
                                                                </p>
                                                            </div>
                                                            <label className="inline-flex items-center gap-2 text-[11px] text-slate-300">
                                                                <input type="checkbox" checked={useCustomTargetStats} onChange={(event) => { setUseCustomTargetStats(event.target.checked); setSelectedEnemyProfileId(""); if (!event.target.checked) { setIsEximus(false); setBossBlastStackCap(false); setIsSteelPath(false); setNearbyEnemyCount(0); setNearbyGasOuterEnemyCount(0); setNearbyBlastEnemyCount(0); } }} />
                                                                Use custom target stats
                                                            </label>
                                                            {useCustomTargetStats && (
                                                                <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                                                                    {selectedEnemyProfile && (
                                                                        <p className="text-[10px] leading-relaxed text-slate-400">
                                                                            {selectedEnemyProfile.notes}{" "}
                                                                            <a href={selectedEnemyProfile.sourceUrl} target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Wiki source</a>
                                                                        </p>
                                                                    )}
                                                                    <p className="text-[10px] leading-relaxed text-slate-500">
                                                                        The finite expected-value encounter tracks Heat's armor-strip timeline, duration-scaled Blast fuses/caps, and Viral, Corrosive, Magnetic, Cold, and Puncture effects between attacks. Direct hits apply the 0.1 s enemy Shield Gate using the selected hit mode; scheduled status ticks remain ungated. Blast radial and Electricity/Gas ticks to configured same-profile neighbors are reported separately from primary TTK; Gas ticks continue after the host dies. Gas radius grows by 0.3m per active proc from its 3m base, capped at 6m. For neighbors entered in the 3–6m annulus, coverage assumes a uniform area distribution; exact positions are not simulated. Neighbor status histories, direct hits, and chained deaths are not modeled. Fractional proc rolls and random outcomes remain mean-field estimates; natural Shield regeneration, external Shield restoration, boss attenuation, and projectile travel are not modeled. The optimizer uses a separate fast scoring proxy. <a href="https://wiki.warframe.com/w/Damage/Gas_Damage" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki: Gas</a>
                                                                    </p>
                                                                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                        <label htmlFor="planner-nearby-enemies" className="text-[10px] text-slate-400">
                                                                            Additional same-profile enemies in 0–3m (Electricity/Gas/Vile Discharge)
                                                                        </label>
                                                                        <input
                                                                            id="planner-nearby-enemies"
                                                                            aria-label="Additional same-profile enemies within 3m for Electricity, Gas, and Vile Discharge"
                                                                            type="number"
                                                                            min={0}
                                                                            max={20 - nearbyGasOuterEnemyCount}
                                                                            step={1}
                                                                            value={nearbyEnemyCount}
                                                                            onChange={(event) => setNearbyEnemyCount(Math.max(0, Math.min(20 - nearbyGasOuterEnemyCount, Math.floor(Number(event.target.value) || 0))))}
                                                                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                        />
                                                                    </div>
                                                                    <p className="text-[10px] leading-relaxed text-slate-500">
                                                                        These neighbors remain inside the fixed 3m Electricity range and base Gas radius. Vile Discharge explosions also use this band; their average falloff assumes uniform area and a linear curve. Exact positions are not modeled.
                                                                    </p>
                                                                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                        <label htmlFor="planner-nearby-gas-outer-enemies" className="text-[10px] text-slate-400">
                                                                            Additional same-profile neighbors in the 3–6m Gas/Vile Discharge annulus
                                                                        </label>
                                                                        <input
                                                                            id="planner-nearby-gas-outer-enemies"
                                                                            aria-label="Additional same-profile neighbors in the 3–6m Gas and Vile Discharge annulus"
                                                                            type="number"
                                                                            min={0}
                                                                            max={20 - nearbyEnemyCount}
                                                                            step={1}
                                                                            value={nearbyGasOuterEnemyCount}
                                                                            onChange={(event) => setNearbyGasOuterEnemyCount(Math.max(0, Math.min(20 - nearbyEnemyCount, Math.floor(Number(event.target.value) || 0))))}
                                                                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                        />
                                                                    </div>
                                                                    <p className="text-[10px] leading-relaxed text-slate-500">
                                                                        Gas reaches the outer ring as active stacks grow the cloud radius. Vile Discharge also uses this band, with area-uniform linear falloff to an estimated 20% at 6m. Finite Gas ticks use current expected stacks; optimizer scoring uses its steady-state radius. Exact positions and the Vile falloff curve are not modeled.
                                                                    </p>
                                                                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                                                        <label htmlFor="planner-nearby-blast-enemies" className="text-[10px] text-slate-400">
                                                                            Additional nearby enemies in Blast's 5 m radius
                                                                        </label>
                                                                        <input
                                                                            id="planner-nearby-blast-enemies"
                                                                            aria-label="Additional nearby enemies in Blast's 5 m radius"
                                                                            type="number"
                                                                            min={0}
                                                                            max={20}
                                                                            step={1}
                                                                            value={nearbyBlastEnemyCount}
                                                                            onChange={(event) => setNearbyBlastEnemyCount(Math.max(0, Math.min(20, Math.floor(Number(event.target.value) || 0))))}
                                                                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                        />
                                                                    </div>
                                                                    <p className="text-[10px] leading-relaxed text-slate-500">
                                                                        The optimizer estimates cap-triggered radial damage from proc arrivals during the fuse and on-death radial damage from the primary target's modeled kill time and expected active stacks. Cap resets are included as an expected stack-count remainder. The finite encounter reports cap and on-death radial hits to these same-profile targets separately; collateral does not change primary TTK. Neighbor status histories and chained deaths are not simulated. <a href="https://wiki.warframe.com/w/Damage/Blast_Damage" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki: Blast</a>. Set 0 to ignore Blast collateral.
                                                                    </p>
                                                                    <label className="inline-flex items-center gap-2 text-[10px] text-slate-400">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={bossBlastStackCap}
                                                                            onChange={(event) => setBossBlastStackCap(event.target.checked)}
                                                                        />
                                                                        Apply boss Blast cap (4 stacks)
                                                                    </label>
                                                                    {bossBlastStackCap && (
                                                                        <p className="text-[10px] leading-relaxed text-slate-500">
                                                                            Current Damage/Calculation rules use a four-stack Blast detonation threshold for bosses. This sets only that threshold; boss attenuation and other boss-specific defenses are not modeled. <a href="https://wiki.warframe.com/w/Damage/Calculation" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Wiki source</a>
                                                                        </p>
                                                                    )}
                                                                    <label className="inline-flex items-center gap-2 text-[10px] text-slate-400">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={punctureVipStackCap}
                                                                            onChange={(event) => setPunctureVipStackCap(event.target.checked)}
                                                                        />
                                                                        Model an Overguarded VIP (Puncture cap: 3 stacks)
                                                                    </label>
                                                                    {punctureVipStackCap && (
                                                                        <p className="text-[10px] leading-relaxed text-slate-500">
                                                                            Applies the Wiki's three-stack Puncture limit to this target and its derived Puncture critical-chance support. Select this only for a VIP enemy with Overguard; the planner does not infer VIP identity or model boss-specific attenuation. <a href="https://wiki.warframe.com/w/Overguard" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Wiki source</a>
                                                                        </p>
                                                                    )}
                                                                    <label className="inline-flex items-center gap-2 text-[10px] text-slate-400">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={isEximus}
                                                                            onChange={(event) => {
                                                                                setIsEximus(event.target.checked);
                                                                                if (event.target.checked) setScaleCustomTargetByLevel(true);
                                                                            }}
                                                                        />
                                                                        Model a standard Eximus target
                                                                    </label>
                                                                    {isEximus && (
                                                                        <p className="text-[10px] leading-relaxed text-slate-500">
                                                                            Uses current Eximus Health/Shield adjustments, standard Armor scaling, and level-scaled base Overguard {EXIMUS_BASE_OVERGUARD}. Radiation statuses can be applied while Overguard is active, but their effects are suppressed until the pool breaks; Cold caps at four stacks, and Blast keeps its normal ten-stack detonation threshold. Special Eximus, squad, and boss modifiers remain unsupported. <a href="https://wiki.warframe.com/w/Overguard" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Wiki source</a>
                                                                        </p>
                                                                    )}
                                                                    <label className="inline-flex items-center gap-2 text-[10px] text-slate-400">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={isSteelPath}
                                                                            disabled={!scaleCustomTargetByLevel}
                                                                            onChange={(event) => setIsSteelPath(event.target.checked)}
                                                                        />
                                                                        Apply Steel Path modifiers (+100 levels, 2.5× Health/Shields)
                                                                    </label>
                                                                    {isSteelPath && (
                                                                        <p className="text-[10px] leading-relaxed text-slate-500">
                                                                            Uses the entered current mission level plus 100, then applies 2.5× Health and Shields. Armor uses the resulting level curve without a separate Steel Path multiplier. Archwing, Railjack, Duviri, squad scaling, and special-unit exceptions are not modeled. <a href="https://wiki.warframe.com/w/Steel_Path" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Wiki source</a>
                                                                        </p>
                                                                    )}
                                                                    <label className="inline-flex items-center gap-2 text-[10px] text-slate-400">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={scaleCustomTargetByLevel}
                                                                            disabled={isEximus}
                                                                            onChange={(event) => { setScaleCustomTargetByLevel(event.target.checked); setSelectedEnemyProfileId(""); if (!event.target.checked) setIsSteelPath(false); }}
                                                                        />
                                                                        Scale entered base stats to an enemy level
                                                                    </label>
                                                                    {scaleCustomTargetByLevel && (
                                                                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                                                            <label className="space-y-1 text-[10px] text-slate-400">
                                                                                <span className="block">Scaling family</span>
                                                                                <select
                                                                                    value={enemyScalingFaction}
                                                                                    onChange={(event) => { setEnemyScalingFaction(event.target.value as EnemyScalingFaction); setSelectedEnemyProfileId(""); }}
                                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
                                                                                >
                                                                                    {ENEMY_SCALING_FACTIONS.map((entry) => (
                                                                                        <option key={entry.value} value={entry.value}>{entry.label}</option>
                                                                                    ))}
                                                                                </select>
                                                                            </label>
                                                                            {([
                                                                                ["Base level", enemyBaseLevel, setEnemyBaseLevel],
                                                                                ["Current level", enemyCurrentLevel, setEnemyCurrentLevel],
                                                                            ] as const).map(([label, value, setter]) => (
                                                                                <label key={label} className="space-y-1 text-[10px] text-slate-400">
                                                                                    <span className="block">{label}</span>
                                                                                    <input
                                                                                        type="number"
                                                                                        min={1}
                                                                                        max={9999}
                                                                                        step={1}
                                                                                        value={value}
                                                                                        onChange={(event) => { setter(Math.max(1, Math.min(9999, Math.floor(Number(event.target.value) || 1)))); setSelectedEnemyProfileId(""); }}
                                                                                        className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
                                                                                    />
                                                                                </label>
                                                                            ))}
                                                                        </div>
                                                                    )}
                                                                    <p className="text-[10px] leading-relaxed text-slate-500">
                                                                        {scaleCustomTargetByLevel
                                                                            ? "Enter base Health, Shields, and Armor. Standard faction level curves and the separate Overguard curve produce current values. Eximus adjustments apply only when selected; Steel Path can be added above."
                                                                            : "Enter current Health, Shields, Overguard, and Armor values."}
                                                                    </p>
                                                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                                                        {(["health", "shields", "overguard", "armor"] as const).map((key) => (
                                                                            <label key={key} className="space-y-1 text-[10px] text-slate-400">
                                                                                <span className="block">{scaleCustomTargetByLevel ? "Base " : "Current "}{key === "shields" ? "Shields" : key[0].toUpperCase() + key.slice(1)}</span>
                                                                                <input
                                                                                    type="number"
                                                                                    min={0}
                                                                                    max={1000000000}
                                                                                    step={key === "armor" ? 1 : 100}
                                                                                    value={isEximus && key === "overguard" ? EXIMUS_BASE_OVERGUARD : customTargetStats[key]}
                                                                                    disabled={isEximus && key === "overguard"}
                                                                                    onChange={(event) => {
                                                                                        setCustomTargetStats((current) => ({
                                                                                            ...current,
                                                                                            [key]: Math.max(0, Math.min(1000000000, Number(event.target.value) || 0)),
                                                                                        }));
                                                                                        setSelectedEnemyProfileId("");
                                                                                    }}
                                                                                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-sky-500"
                                                                                />
                                                                            </label>
                                                                        ))}
                                                                    </div>
                                                                    {scaleCustomTargetByLevel && (
                                                                        <div className="font-mono text-[10px] text-slate-500">
                                                                            Scaled current values: Health {Math.round(resolvedCustomTargetStats.health)}, Shields {Math.round(resolvedCustomTargetStats.shields)}, Overguard {Math.round(resolvedCustomTargetStats.overguard)}, Armor {Math.round(resolvedCustomTargetStats.armor)}
                                                                        </div>
                                                                    )}
                                                                    <label className="inline-flex items-center gap-2 text-[10px] text-slate-400">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={customToxinBypassesShields}
                                                                            onChange={(event) => { setCustomToxinBypassesShields(event.target.checked); setSelectedEnemyProfileId(""); }}
                                                                        />
                                                                        Toxin bypasses Shields (turn off for Hounds or Treasurers)
                                                                    </label>
                                                                    <label className="block space-y-1 text-[10px] text-slate-400">
                                                                        <span>Hit behavior during enemy Shield Gate</span>
                                                                        <select
                                                                            aria-label="Hit behavior during enemy Shield Gate"
                                                                            value={enemyShieldGateHitMode}
                                                                            onChange={(event) => setEnemyShieldGateHitMode(event.target.value as typeof enemyShieldGateHitMode)}
                                                                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
                                                                        >
                                                                            <option value="body">Body hit: 5% direct Health damage</option>
                                                                            <option value="weakspot">Weakspot: bypass gate</option>
                                                                            <option value="blockedArea">Slam/AoE: direct hit blocked</option>
                                                                        </select>
                                                                        <span className="block leading-relaxed text-slate-500">
                                                                            Enemy Gates last 0.1 s after Shields break. This selection applies to each direct attack in the finite encounter and direct-hit sequence; status ticks stay ungated. Shield regeneration and weapon-specific weakspot eligibility are not inferred. <a href="https://wiki.warframe.com/w/Shield#Shield_Gating" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Wiki source</a>
                                                                        </span>
                                                                    </label>
                                                                    <div>
                                                                        <div className="mb-1 text-[10px] text-slate-500">Status immunities</div>
                                                                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                                                                            {STATUS_DAMAGE_TYPES.map((type) => (
                                                                                <label key={type} className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                                                                                    <input
                                                                                        type="checkbox"
                                                                                        checked={targetStatusImmunities.includes(type)}
                                                                                        onChange={(event) => {
                                                                                            setTargetStatusImmunities((current) => event.target.checked
                                                                                                ? [...new Set([...current, type])]
                                                                                                : current.filter((value) => value !== type));
                                                                                            setSelectedEnemyProfileId("");
                                                                                        }}
                                                                                    />
                                                                                    {type[0].toUpperCase() + type.slice(1)}
                                                                                </label>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {weapon ? (
                                <div className="grid xl:grid-cols-[280px_minmax(0,1fr)] gap-4 p-4">
                                    <ModBuilderSidebarSection
                                        weapon={weapon}
                                        displayedCapacity={displayedCapacity}
                                        buildCfg={buildCfg}
                                        activeMetrics={activeMetrics}
                                        selectedAttackIdx={selectedAttackIdx}
                                        setSelectedAttackIdx={setSelectedAttackIdx}
                                        infoTab={infoTab}
                                        setInfoTab={setInfoTab}
                                        showMathWindow={showMathWindow}
                                        setShowMathWindow={setShowMathWindow}
                                        phantasmaAltFireModelNote={phantasmaAltFireModelNote}
                                        phantasmaChargeAmmo={phantasmaChargeAmmo}
                                        setPhantasmaChargeAmmo={setPhantasmaChargeAmmo}
                                        activeCalcWeapon={activeCalcWeapon}
                                        attackDamageRampNote={attackDamageRampNote}
                                        meleeDpsModelNote={meleeDpsModelNote}
                                        meleeAverageDps={meleeAverageDps}
                                        meleeDpsInputs={meleeDpsInputs}
                                        stanceMod={stanceMod}
                                        activeAttackDpsUnavailable={activeAttackDpsUnavailable}
                                        activeSustainedDpsUnavailable={activeSustainedDpsUnavailable}
                                        activeOverpressuredRoundsSelected={activeOverpressuredRoundsSelected}
                                        activeSentientIncisionUnsupportedTarget={activeSentientIncisionUnsupportedTarget}
                                        activeSentientIncisionOverguardTimelineLimit={activeSentientIncisionOverguardTimelineLimit}
                                        finiteMetrics={finiteMetrics}
                                        activeDamageTypeSources={activeDamageTypeSources}
                                        goal={goal}
                                        activeTargetSummary={activeTargetSummary}
                                        activeWeaponState={activeWeaponState}
                                        activeIncarnonUnsupportedLines={activeIncarnonUnsupportedLines}
                                        activeIncarnonHasExpectedHitProcs={activeIncarnonHasExpectedHitProcs}
                                        conditionalState={conditionalState}
                                        activeBuildEffects={activeBuildEffects}
                                        expectedKillRatePerSecond={expectedKillRatePerSecond}
                                        externalStatusTypeCount={externalStatusTypeCount}
                                        externalStatusTypes={externalStatusTypes}
                                        activeTargetAttackDamage={activeTargetAttackDamage}
                                        activeTargetAttackSequence={activeTargetAttackSequence}
                                        activeAttackEventLabel={activeAttackEventLabel}
                                        activeTargetEncounter={activeTargetEncounter}
                                        encounterTargetMetrics={encounterTargetMetrics}
                                        activeEncounterStatusSummary={activeEncounterStatusSummary}
                                        activeBuildHasTennokai={activeBuildHasTennokai}
                                        tennokaiTimeline={tennokaiTimeline}
                                        tennokaiRegularHitsBetweenHeavy={tennokaiRegularHitsBetweenHeavy}
                                        tennokaiBlockedHitsBetweenHeavy={tennokaiBlockedHitsBetweenHeavy}
                                        activeProcMixLabel={activeProcMixLabel}
                                        activeSentientIncisionSelected={activeSentientIncisionSelected}
                                        activeTargetAssumptions={activeTargetAssumptions}
                                        displayedReasoning={displayedReasoning}
                                        reasoning={reasoning}
                                    />

                                    <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-4">
                                        <div className="flex items-center justify-between mb-3">
                                            <div>
                                                <div className="text-[11px] uppercase tracking-[0.22em] text-slate-500">Mod Configuration</div>
                                                <div className="text-sm text-slate-300">
                                                    {supportsStanceLikeMods(weapon)
                                                        ? "8 standard slots, plus stance/exilus/arcane support."
                                                        : "8 standard slots, plus exilus/arcane support where the weapon type allows it."}
                                                </div>
                                            </div>
                                            <div className="text-[10px] text-slate-500">{slots.filter(Boolean).length}/{SLOT_COUNT} slots filled</div>
                                        </div>

                                        <div className="space-y-3">
                                            {supportsStanceLikeMods(weapon) ? (
                                                <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_280px]">
                                                    <div className="space-y-3">
                                                        <div className="grid grid-cols-2 2xl:grid-cols-4 gap-3">
                                                            <div className="hidden 2xl:block" />
                                                            <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-2 2xl:col-start-2">
                                                                <div className="mb-2 flex items-center justify-between text-[10px] uppercase tracking-wide text-slate-500">
                                                                    <span>Stance</span>
                                                                    <PolarityPicker value={stancePol} onChange={setStancePol} />
                                                                </div>
                                                                {stanceMods.length > 0 ? (
                                                                    <ModSlot headIsWeakPoint={targetHeadIsWeakPoint} selectedAttackName={activeCalcWeapon?.selectedAttackName} selectedAttackTrigger={activeCalcWeapon?.trigger} selectedAttackIsAreaDamage={activeCalcWeapon?.selectedAttackIsAreaDamage} targetFaction={factionOn ? faction : ""} targetHasOverguard={activeTargetAssumptions.overguard > 0} targetHasShields={activeTargetAssumptions.shields > 0} selectedAttackUsesSlamDamageBonus={activeCalcWeapon?.selectedAttackUsesSlamDamageBonus === true} selectedWeaponName={activeCalcWeapon?.name} selectedAttackHeadshotRate={activeTargetAssumptions.headshotHitRate} deadlyManeuversShotsRemaining={deadlyManeuversShotsRemaining} criticalPrecisionHeadshotProjectiles={criticalPrecisionHeadshotProjectiles} unseenDreadInvisibilityActive={unseenDreadInvisibilityActive} criticalMutationPriorKills={criticalMutationPriorKills} necrophagicVigorHealthDrained={necrophagicVigorHealthDrained} battacorAltFireChargeCount={battacorAltFireChargeCount} sentientBarrageNextDischargeReady={sentientBarrageNextDischargeReady} strainInfectionCystsAtImpact={strainInfectionCystsAtImpact} selectedSwipeTargetCount={targetProfileOverride?.nearbySwipeTargetCount ?? 0} selectedVulcanBlitzEnemyCount={targetProfileOverride?.nearbyVulcanBlitzEnemyCount ?? 0} selectedVulcanBlitzAverageDistanceMeters={targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters ?? 0} selectedAcidShellsEnemyCount={targetProfileOverride?.nearbyAcidShellsEnemyCount ?? 0} selectedAcidShellsAverageDistanceMeters={targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters ?? 0} selectedThermomagneticShellsEnemyCount={targetProfileOverride?.nearbyThermomagneticShellsEnemyCount ?? 0} selectedThermomagneticShellsAverageDistanceMeters={targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters ?? 0} selectedCombustionBeamEnemyCount={targetProfileOverride?.nearbyCombustionBeamEnemyCount ?? 0} selectedCombustionBeamAverageDistanceMeters={targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters ?? 0} selectedTargetIsSteelPath={targetProfileOverride?.isSteelPathTarget === true} selectedTennokaiBlockedHitsBetweenHeavy={tennokaiBlockedHitsBetweenHeavy} selectedGoal={goal} key={`${weapon.uniqueName}:stance`} index={0} label="Stance" mod={stanceMod} rank={stanceRank}
                                                                        slotPolarity={stancePol} compatMods={stanceMods}
                                                                        usedGroups={usedGroups} ownedUniqueNames={ownedSet} onlyOwned={false}
                                                                        excluded={excluded}
                                                                        locked={!!fixedStanceMod}
                                                                        onChange={(_, m) => { setStanceMod(m); setStanceRank(m ? m.fusionLimit : 0); }}
                                                                        onRankChange={(_, r) => setStanceRank(r)}
                                                                        onPolarityChange={(_, p) => setStancePol(p)}
                                                                        onToggleExclude={toggleExclude}
                                                                        effDrain={stanceMod ? effectiveDrain(stanceMod, stancePol, stanceRank) : 0}
                                                                        compactEmpty={true} />
                                                                ) : (
                                                                    <div className="rounded-lg border border-dashed border-slate-700 px-3 py-6 text-center text-[11px] text-slate-600">
                                                                        No stance slot available.
                                                                    </div>
                                                                )}
                                                                {fixedStanceMod && (
                                                                    <div className="mt-2 text-[10px] text-slate-500">
                                                                        This exalted weapon uses a permanent built-in stance.
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-2 2xl:col-start-3">
                                                                <div className="mb-2 flex items-center justify-between text-[10px] uppercase tracking-wide text-slate-500">
                                                                    <span>Exilus</span>
                                                                    <button onClick={() => { setHasExilus(v => !v); if (hasExilus) { setExilusMod(null); setExilusRank(0); } }}
                                                                        className="rounded-full border border-slate-700 px-2 py-0.5 text-[9px] text-slate-300">
                                                                        {hasExilus ? "Installed" : "Unlock"}
                                                                    </button>
                                                                </div>
                                                                {hasExilus ? (
                                                                    <ModSlot headIsWeakPoint={targetHeadIsWeakPoint} selectedAttackName={activeCalcWeapon?.selectedAttackName} selectedAttackTrigger={activeCalcWeapon?.trigger} selectedAttackIsAreaDamage={activeCalcWeapon?.selectedAttackIsAreaDamage} targetFaction={factionOn ? faction : ""} targetHasOverguard={activeTargetAssumptions.overguard > 0} targetHasShields={activeTargetAssumptions.shields > 0} selectedAttackUsesSlamDamageBonus={activeCalcWeapon?.selectedAttackUsesSlamDamageBonus === true} selectedWeaponName={activeCalcWeapon?.name} selectedAttackHeadshotRate={activeTargetAssumptions.headshotHitRate} deadlyManeuversShotsRemaining={deadlyManeuversShotsRemaining} criticalPrecisionHeadshotProjectiles={criticalPrecisionHeadshotProjectiles} unseenDreadInvisibilityActive={unseenDreadInvisibilityActive} criticalMutationPriorKills={criticalMutationPriorKills} necrophagicVigorHealthDrained={necrophagicVigorHealthDrained} battacorAltFireChargeCount={battacorAltFireChargeCount} sentientBarrageNextDischargeReady={sentientBarrageNextDischargeReady} strainInfectionCystsAtImpact={strainInfectionCystsAtImpact} selectedSwipeTargetCount={targetProfileOverride?.nearbySwipeTargetCount ?? 0} selectedVulcanBlitzEnemyCount={targetProfileOverride?.nearbyVulcanBlitzEnemyCount ?? 0} selectedVulcanBlitzAverageDistanceMeters={targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters ?? 0} selectedAcidShellsEnemyCount={targetProfileOverride?.nearbyAcidShellsEnemyCount ?? 0} selectedAcidShellsAverageDistanceMeters={targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters ?? 0} selectedThermomagneticShellsEnemyCount={targetProfileOverride?.nearbyThermomagneticShellsEnemyCount ?? 0} selectedThermomagneticShellsAverageDistanceMeters={targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters ?? 0} selectedCombustionBeamEnemyCount={targetProfileOverride?.nearbyCombustionBeamEnemyCount ?? 0} selectedCombustionBeamAverageDistanceMeters={targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters ?? 0} selectedTargetIsSteelPath={targetProfileOverride?.isSteelPathTarget === true} selectedTennokaiBlockedHitsBetweenHeavy={tennokaiBlockedHitsBetweenHeavy} selectedGoal={goal} key={`${weapon.uniqueName}:exilus`} index={0} label="Exilus" mod={exilusMod} rank={exilusRank}
                                                                        slotPolarity={exilusPol} compatMods={compatMods}
                                                                        usedGroups={usedGroups} ownedUniqueNames={ownedSet} onlyOwned={false}
                                                                        isExilusSlot={true}
                                                                        excluded={excluded}
                                                                        onChange={handleExilusChange}
                                                                        onRankChange={(_, r) => setExilusRank(r)}
                                                                        onPolarityChange={(_, p) => setExilusPol(p)}
                                                                        onToggleExclude={toggleExclude}
                                                                    effDrain={exilusMod ? effectiveDrain(exilusMod, exilusPol, exilusRank) : 0}
                                                                    compactEmpty={true}
                                                                    draggable={!!exilusMod}
                                                                    isDragOver={dragOverSlot?.kind === "exilus"}
                                                                    onDragStartSlot={() => setDraggedSlot({ kind: "exilus", index: 0 })}
                                                                    onDragEndSlot={() => { setDraggedSlot(null); setDragOverSlot(null); }}
                                                                    onDragOverSlot={() => setDragOverSlot(canSwapSlots(draggedSlot, { kind: "exilus", index: 0 }) ? { kind: "exilus", index: 0 } : null)}
                                                                    onDropSlot={() => handleDropSwap({ kind: "exilus", index: 0 })} />
                                                                ) : (
                                                                    <div className="rounded-lg border border-dashed border-slate-700 px-3 py-6 text-center text-[11px] text-slate-600">
                                                                        Requires an Exilus Adapter.
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <div className="hidden 2xl:block" />
                                                        </div>
                                                        <div className="grid auto-rows-[minmax(216px,auto)] grid-cols-2 2xl:grid-cols-4 gap-3">
                                                            {slots.map((mod, i) => (
                                                                <ModSlot headIsWeakPoint={targetHeadIsWeakPoint} selectedAttackName={activeCalcWeapon?.selectedAttackName} selectedAttackTrigger={activeCalcWeapon?.trigger} selectedAttackIsAreaDamage={activeCalcWeapon?.selectedAttackIsAreaDamage} targetFaction={factionOn ? faction : ""} targetHasOverguard={activeTargetAssumptions.overguard > 0} targetHasShields={activeTargetAssumptions.shields > 0} selectedAttackUsesSlamDamageBonus={activeCalcWeapon?.selectedAttackUsesSlamDamageBonus === true} selectedWeaponName={activeCalcWeapon?.name} selectedAttackHeadshotRate={activeTargetAssumptions.headshotHitRate} deadlyManeuversShotsRemaining={deadlyManeuversShotsRemaining} criticalPrecisionHeadshotProjectiles={criticalPrecisionHeadshotProjectiles} unseenDreadInvisibilityActive={unseenDreadInvisibilityActive} criticalMutationPriorKills={criticalMutationPriorKills} necrophagicVigorHealthDrained={necrophagicVigorHealthDrained} battacorAltFireChargeCount={battacorAltFireChargeCount} sentientBarrageNextDischargeReady={sentientBarrageNextDischargeReady} strainInfectionCystsAtImpact={strainInfectionCystsAtImpact} selectedSwipeTargetCount={targetProfileOverride?.nearbySwipeTargetCount ?? 0} selectedVulcanBlitzEnemyCount={targetProfileOverride?.nearbyVulcanBlitzEnemyCount ?? 0} selectedVulcanBlitzAverageDistanceMeters={targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters ?? 0} selectedAcidShellsEnemyCount={targetProfileOverride?.nearbyAcidShellsEnemyCount ?? 0} selectedAcidShellsAverageDistanceMeters={targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters ?? 0} selectedThermomagneticShellsEnemyCount={targetProfileOverride?.nearbyThermomagneticShellsEnemyCount ?? 0} selectedThermomagneticShellsAverageDistanceMeters={targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters ?? 0} selectedCombustionBeamEnemyCount={targetProfileOverride?.nearbyCombustionBeamEnemyCount ?? 0} selectedCombustionBeamAverageDistanceMeters={targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters ?? 0} selectedTargetIsSteelPath={targetProfileOverride?.isSteelPathTarget === true} selectedTennokaiBlockedHitsBetweenHeavy={tennokaiBlockedHitsBetweenHeavy} selectedGoal={goal} key={`${weapon.uniqueName}:main:${i}`} index={i} mod={mod} rank={ranks[i] ?? 0}
                                                                    slotPolarity={slotPols[i] ?? ""} compatMods={compatMods}
                                                                    usedGroups={usedGroups} ownedUniqueNames={ownedSet} onlyOwned={false}
                                                                    excluded={excluded}
                                                                    onChange={handleSlotChange} onRankChange={handleRankChange}
                                                                    onPolarityChange={handlePolChange}
                                                                    onToggleExclude={toggleExclude}
                                                                    effDrain={mod ? effectiveDrain(mod, slotPols[i] ?? "", ranks[i]) : 0}
                                                                    draggable={!!mod}
                                                                    isDragOver={dragOverSlot?.kind === "main" && dragOverSlot.index === i}
                                                                    onDragStartSlot={() => setDraggedSlot({ kind: "main", index: i })}
                                                                    onDragEndSlot={() => { setDraggedSlot(null); setDragOverSlot(null); }}
                                                                    onDragOverSlot={() => setDragOverSlot(canSwapSlots(draggedSlot, { kind: "main", index: i }) ? { kind: "main", index: i } : null)}
                                                                    onDropSlot={() => handleDropSwap({ kind: "main", index: i })} />
                                                            ))}
                                                        </div>
                                                    </div>
                                                    <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-3 self-start">
                                                        <div className="mb-2 flex items-center justify-between">
                                                            <div className="text-[10px] uppercase tracking-wide text-slate-500">Arcane</div>
                                                            {arcane1 && (
                                                                <button
                                                                    onClick={() => setIncludeArcaneStats(v => !v)}
                                                                    className={[
                                                                        "rounded-full border px-2 py-0.5 text-[9px] transition-colors",
                                                                        includeArcaneStats
                                                                            ? "border-violet-700/60 bg-violet-950/30 text-violet-300"
                                                                            : "border-slate-700 text-slate-500",
                                                                    ].join(" ")}
                                                                >
                                                                    {includeArcaneStats ? "Stats On" : "Stats Off"}
                                                                </button>
                                                            )}
                                                        </div>
                                                        <ArcaneSlot headIsWeakPoint={targetHeadIsWeakPoint} label="Arcane Enhancement" arcane={arcane1} rank={arcane1Rank}
                                                            onChange={setArcane1} onRankChange={setArcane1Rank}
                                                            availableArcanes={weaponArcanes} />
                                                        {weaponArcanes.some((arcane) => !!arcane.armorScaledWeaponDamage) && (
                                                            <div className="mt-2 space-y-1.5 rounded-lg border border-violet-900/50 bg-violet-950/15 p-2">
                                                                <label htmlFor="warframe-armor-input" className="block text-[10px] font-semibold text-slate-300">Warframe Armor · Primary Bulwark</label>
                                                                <input
                                                                    id="warframe-armor-input"
                                                                    aria-label="Warframe Armor for Primary Bulwark"
                                                                    type="number"
                                                                    min={0}
                                                                    max={10000}
                                                                    step={1}
                                                                    value={warframeArmorInput}
                                                                    onChange={(event) => setWarframeArmorInput(event.target.value)}
                                                                    placeholder="Enter armor to model Bulwark"
                                                                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 placeholder:text-slate-600"
                                                                />
                                                                <p className="text-[9px] leading-relaxed text-slate-500">Damage scales from armor above 1,000 and caps at 1,500. The value is saved with this planner build.</p>
                                                                {(arcane1?.armorScaledWeaponDamage || optArcane) && warframeArmor === undefined && (
                                                                    <p role="status" className="text-[9px] leading-relaxed text-amber-300">Primary Bulwark is not calculated or considered by Auto Optimize until Warframe Armor is entered.</p>
                                                                )}
                                                                {arcane1?.armorScaledWeaponDamage && warframeArmor !== undefined && (
                                                                    <p className="text-[9px] text-violet-300">Selected rank bonus: +{(((getArcaneEffectAtRank(arcane1, arcane1Rank, warframeArmor)?.damageBonus ?? 0) * 100).toFixed(1))}% base weapon damage.</p>
                                                                )}
                                                            </div>
                                                        )}
                                                        {warframeEnergyArcanePanel}
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_280px]">
                                                    <div className="space-y-3">
                                                        <div className="grid auto-rows-[minmax(216px,auto)] grid-cols-2 2xl:grid-cols-4 gap-3">
                                                            {slots.map((mod, i) => (
                                                                <ModSlot headIsWeakPoint={targetHeadIsWeakPoint} selectedAttackName={activeCalcWeapon?.selectedAttackName} selectedAttackTrigger={activeCalcWeapon?.trigger} selectedAttackIsAreaDamage={activeCalcWeapon?.selectedAttackIsAreaDamage} targetFaction={factionOn ? faction : ""} targetHasOverguard={activeTargetAssumptions.overguard > 0} targetHasShields={activeTargetAssumptions.shields > 0} selectedAttackUsesSlamDamageBonus={activeCalcWeapon?.selectedAttackUsesSlamDamageBonus === true} selectedWeaponName={activeCalcWeapon?.name} selectedAttackHeadshotRate={activeTargetAssumptions.headshotHitRate} deadlyManeuversShotsRemaining={deadlyManeuversShotsRemaining} criticalPrecisionHeadshotProjectiles={criticalPrecisionHeadshotProjectiles} unseenDreadInvisibilityActive={unseenDreadInvisibilityActive} criticalMutationPriorKills={criticalMutationPriorKills} necrophagicVigorHealthDrained={necrophagicVigorHealthDrained} battacorAltFireChargeCount={battacorAltFireChargeCount} sentientBarrageNextDischargeReady={sentientBarrageNextDischargeReady} strainInfectionCystsAtImpact={strainInfectionCystsAtImpact} selectedSwipeTargetCount={targetProfileOverride?.nearbySwipeTargetCount ?? 0} selectedVulcanBlitzEnemyCount={targetProfileOverride?.nearbyVulcanBlitzEnemyCount ?? 0} selectedVulcanBlitzAverageDistanceMeters={targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters ?? 0} selectedAcidShellsEnemyCount={targetProfileOverride?.nearbyAcidShellsEnemyCount ?? 0} selectedAcidShellsAverageDistanceMeters={targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters ?? 0} selectedThermomagneticShellsEnemyCount={targetProfileOverride?.nearbyThermomagneticShellsEnemyCount ?? 0} selectedThermomagneticShellsAverageDistanceMeters={targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters ?? 0} selectedCombustionBeamEnemyCount={targetProfileOverride?.nearbyCombustionBeamEnemyCount ?? 0} selectedCombustionBeamAverageDistanceMeters={targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters ?? 0} selectedTargetIsSteelPath={targetProfileOverride?.isSteelPathTarget === true} selectedTennokaiBlockedHitsBetweenHeavy={tennokaiBlockedHitsBetweenHeavy} selectedGoal={goal} key={`${weapon.uniqueName}:main:${i}`} index={i} mod={mod} rank={ranks[i] ?? 0}
                                                                    slotPolarity={slotPols[i] ?? ""} compatMods={compatMods}
                                                                    usedGroups={usedGroups} ownedUniqueNames={ownedSet} onlyOwned={false}
                                                                    excluded={excluded}
                                                                    onChange={handleSlotChange} onRankChange={handleRankChange}
                                                                    onPolarityChange={handlePolChange}
                                                                    onToggleExclude={toggleExclude}
                                                                    effDrain={mod ? effectiveDrain(mod, slotPols[i] ?? "", ranks[i]) : 0}
                                                                    draggable={!!mod}
                                                                    isDragOver={dragOverSlot?.kind === "main" && dragOverSlot.index === i}
                                                                    onDragStartSlot={() => setDraggedSlot({ kind: "main", index: i })}
                                                                    onDragEndSlot={() => { setDraggedSlot(null); setDragOverSlot(null); }}
                                                                    onDragOverSlot={() => setDragOverSlot(canSwapSlots(draggedSlot, { kind: "main", index: i }) ? { kind: "main", index: i } : null)}
                                                                    onDropSlot={() => handleDropSwap({ kind: "main", index: i })} />
                                                            ))}
                                                        </div>
                                                    </div>
                                                    <div className="flex min-h-[435px] flex-col justify-center gap-3">
                                                        <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-3">
                                                            <div className="mb-2 flex items-center justify-between">
                                                                <div className="text-[10px] uppercase tracking-wide text-slate-500">Arcane</div>
                                                                {arcane1 && (
                                                                    <button
                                                                        onClick={() => setIncludeArcaneStats(v => !v)}
                                                                        className={[
                                                                            "rounded-full border px-2 py-0.5 text-[9px] transition-colors",
                                                                            includeArcaneStats
                                                                                ? "border-violet-700/60 bg-violet-950/30 text-violet-300"
                                                                                : "border-slate-700 text-slate-500",
                                                                        ].join(" ")}
                                                                    >
                                                                        {includeArcaneStats ? "Stats On" : "Stats Off"}
                                                                    </button>
                                                                )}
                                                            </div>
                                                            <ArcaneSlot headIsWeakPoint={targetHeadIsWeakPoint} label="Arcane Enhancement" arcane={arcane1} rank={arcane1Rank}
                                                                onChange={setArcane1} onRankChange={setArcane1Rank}
                                                                availableArcanes={weaponArcanes} />
                                                            {weaponArcanes.some((arcane) => !!arcane.armorScaledWeaponDamage) && (
                                                                <div className="mt-2 space-y-1.5 rounded-lg border border-violet-900/50 bg-violet-950/15 p-2">
                                                                    <label htmlFor="warframe-armor-input" className="block text-[10px] font-semibold text-slate-300">Warframe Armor · Primary Bulwark</label>
                                                                    <input
                                                                        id="warframe-armor-input"
                                                                        aria-label="Warframe Armor for Primary Bulwark"
                                                                        type="number"
                                                                        min={0}
                                                                        max={10000}
                                                                        step={1}
                                                                        value={warframeArmorInput}
                                                                        onChange={(event) => setWarframeArmorInput(event.target.value)}
                                                                        placeholder="Enter armor to model Bulwark"
                                                                        className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 placeholder:text-slate-600"
                                                                    />
                                                                    <p className="text-[9px] leading-relaxed text-slate-500">Damage scales from armor above 1,000 and caps at 1,500. The value is saved with this planner build.</p>
                                                                    {(arcane1?.armorScaledWeaponDamage || optArcane) && warframeArmor === undefined && (
                                                                        <p role="status" className="text-[9px] leading-relaxed text-amber-300">Primary Bulwark is not calculated or considered by Auto Optimize until Warframe Armor is entered.</p>
                                                                    )}
                                                                    {arcane1?.armorScaledWeaponDamage && warframeArmor !== undefined && (
                                                                        <p className="text-[9px] text-violet-300">Selected rank bonus: +{(((getArcaneEffectAtRank(arcane1, arcane1Rank, warframeArmor)?.damageBonus ?? 0) * 100).toFixed(1))}% base weapon damage.</p>
                                                                    )}
                                                                </div>
                                                            )}
                                                            {warframeEnergyArcanePanel}
                                                        </div>
                                                        <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-2">
                                                            <div className="mb-2 flex items-center justify-between text-[10px] uppercase tracking-wide text-slate-500">
                                                                <span>Exilus</span>
                                                                <button onClick={() => { setHasExilus(v => !v); if (hasExilus) { setExilusMod(null); setExilusRank(0); } }}
                                                                    className="rounded-full border border-slate-700 px-2 py-0.5 text-[9px] text-slate-300">
                                                                    {hasExilus ? "Installed" : "Unlock"}
                                                                </button>
                                                            </div>
                                                            {hasExilus ? (
                                                                <ModSlot headIsWeakPoint={targetHeadIsWeakPoint} selectedAttackName={activeCalcWeapon?.selectedAttackName} selectedAttackTrigger={activeCalcWeapon?.trigger} selectedAttackIsAreaDamage={activeCalcWeapon?.selectedAttackIsAreaDamage} targetFaction={factionOn ? faction : ""} targetHasOverguard={activeTargetAssumptions.overguard > 0} targetHasShields={activeTargetAssumptions.shields > 0} selectedAttackUsesSlamDamageBonus={activeCalcWeapon?.selectedAttackUsesSlamDamageBonus === true} selectedWeaponName={activeCalcWeapon?.name} selectedAttackHeadshotRate={activeTargetAssumptions.headshotHitRate} deadlyManeuversShotsRemaining={deadlyManeuversShotsRemaining} criticalPrecisionHeadshotProjectiles={criticalPrecisionHeadshotProjectiles} unseenDreadInvisibilityActive={unseenDreadInvisibilityActive} criticalMutationPriorKills={criticalMutationPriorKills} necrophagicVigorHealthDrained={necrophagicVigorHealthDrained} battacorAltFireChargeCount={battacorAltFireChargeCount} sentientBarrageNextDischargeReady={sentientBarrageNextDischargeReady} strainInfectionCystsAtImpact={strainInfectionCystsAtImpact} selectedSwipeTargetCount={targetProfileOverride?.nearbySwipeTargetCount ?? 0} selectedVulcanBlitzEnemyCount={targetProfileOverride?.nearbyVulcanBlitzEnemyCount ?? 0} selectedVulcanBlitzAverageDistanceMeters={targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters ?? 0} selectedAcidShellsEnemyCount={targetProfileOverride?.nearbyAcidShellsEnemyCount ?? 0} selectedAcidShellsAverageDistanceMeters={targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters ?? 0} selectedThermomagneticShellsEnemyCount={targetProfileOverride?.nearbyThermomagneticShellsEnemyCount ?? 0} selectedThermomagneticShellsAverageDistanceMeters={targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters ?? 0} selectedCombustionBeamEnemyCount={targetProfileOverride?.nearbyCombustionBeamEnemyCount ?? 0} selectedCombustionBeamAverageDistanceMeters={targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters ?? 0} selectedTargetIsSteelPath={targetProfileOverride?.isSteelPathTarget === true} selectedTennokaiBlockedHitsBetweenHeavy={tennokaiBlockedHitsBetweenHeavy} selectedGoal={goal} key={`${weapon.uniqueName}:exilus`} index={0} label="Exilus" mod={exilusMod} rank={exilusRank}
                                                                    slotPolarity={exilusPol} compatMods={compatMods}
                                                                    usedGroups={usedGroups} ownedUniqueNames={ownedSet} onlyOwned={false}
                                                                    isExilusSlot={true}
                                                                    excluded={excluded}
                                                                    onChange={handleExilusChange}
                                                                    onRankChange={(_, r) => setExilusRank(r)}
                                                                    onPolarityChange={(_, p) => setExilusPol(p)}
                                                                    onToggleExclude={toggleExclude}
                                                                    effDrain={exilusMod ? effectiveDrain(exilusMod, exilusPol, exilusRank) : 0}
                                                                    compactEmpty={true}
                                                                    draggable={!!exilusMod}
                                                                    isDragOver={dragOverSlot?.kind === "exilus"}
                                                                    onDragStartSlot={() => setDraggedSlot({ kind: "exilus", index: 0 })}
                                                                    onDragEndSlot={() => { setDraggedSlot(null); setDragOverSlot(null); }}
                                                                    onDragOverSlot={() => setDragOverSlot(canSwapSlots(draggedSlot, { kind: "exilus", index: 0 }) ? { kind: "exilus", index: 0 } : null)}
                                                                    onDropSlot={() => handleDropSwap({ kind: "exilus", index: 0 })} />
                                                            ) : (
                                                                <div className="rounded-lg border border-dashed border-slate-700 px-3 py-6 text-center text-[11px] text-slate-600">
                                                                    Requires an Exilus Adapter.
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            )}

                                            <div className="text-[10px] text-slate-500">
                                                Rivens are configured by selecting a Riven from any standard mod slot.
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                ) : (
                                    <div className="p-6 text-center text-slate-500 text-sm">
                                        Choose a weapon from the Arsenal header to start building.
                                    </div>
                                )}
                            </div>

                            <ModBuilderAdvancedAnalysisSection
                                weapon={weapon}
                                allSlotsForCap={allSlotsForCap}
                                allRanksForCap={allRanksForCap}
                                includeArcaneStats={includeArcaneStats}
                                arcane1={arcane1}
                                arcane1Rank={arcane1Rank}
                                warframeArmor={warframeArmor}
                                arcaneEnergyContext={arcaneEnergyContext}
                                conditionalState={conditionalState}
                                targetProfileOverride={targetProfileOverride}
                                factionOn={factionOn}
                                faction={faction}
                                activeTargetAssumptions={activeTargetAssumptions}
                                activeSentientIncisionSelected={activeSentientIncisionSelected}
                                activeNonSentientAttackDpsUnavailable={activeNonSentientAttackDpsUnavailable}
                                activeNonSentientSustainedDpsUnavailable={activeNonSentientSustainedDpsUnavailable}
                                activeFluxOverdriveMaximumOscillatingStatusChancePercent={activeFluxOverdriveMaximumOscillatingStatusChancePercent}
                                fluxOverdriveOscillatingStatusChancePercent={fluxOverdriveOscillatingStatusChancePercent}
                                activeAttackDpsUnavailable={activeAttackDpsUnavailable}
                                activeMetrics={activeMetrics}
                                selectedAttackIdx={selectedAttackIdx}
                                setSelectedAttackIdx={setSelectedAttackIdx}
                            />

                            <ModBuilderIncarnonModal
                                activeIncarnonTier={activeIncarnonTier}
                                incarnonDialogRef={incarnonDialogRef}
                                buildCfg={buildCfg}
                                setIncarnonPickerTier={setIncarnonPickerTier}
                                setIncarnonTierSelection={setIncarnonTierSelection}
                                clearIncarnonTierSelection={clearIncarnonTierSelection}
                            />

                            <ModBuilderMathModal
                                showMathWindow={showMathWindow}
                                setShowMathWindow={setShowMathWindow}
                                mathDialogRef={mathDialogRef}
                                activeAttackDpsUnavailable={activeAttackDpsUnavailable}
                                activeCalcWeapon={activeCalcWeapon}
                                displayedMath={displayedMath}
                            />

                </>
            )}
        </div>
    );
}


