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
    clampMeleeComboMultiplier,
    getMeleeComboRules,
    supportsStanceLikeMods,
    usesMeleeDamageModel,
    type WeaponEntry,
    getWeaponCatalog,
    getWeaponDisplayName,
} from "../../domain/catalog/weaponCatalog";
import {
    getIncarnonRecordForWeapon,
    type IncarnonTier,
} from "../../domain/catalog/incarnonCatalog";
import { filterBuilderExpertVariants, getModsForWeapon, getStancesForWeapon, type ModEntry } from "../../domain/catalog/modCatalog";
import { getEnemyProfile } from "../../domain/catalog/enemyProfiles";
import { getArcanesForWeapon, type ArcaneEntry } from "../../domain/catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "../../domain/logic/arcaneEffects";
import { normalizeAvengingTruthIncomingDamageBlocked, normalizeBattacorAltFireChargeCount, normalizeCriticalMutationPriorKills, normalizeCriticalPrecisionHeadshotProjectiles, normalizeDeadlyManeuversShotsRemaining, normalizeDreadfulKillshotCurrentHealth, normalizeEnergyChannelEnergySpent, normalizeFluxOverdriveOscillatingStatusChancePercent, normalizeNecrophagicVigorHealthDrained, normalizeStrainInfectionCystCount, type ConditionalState } from "../../domain/logic/damageCalc";
import { DEFAULT_STATIC_DISCHARGE_FIRST_ANIMATION_SECONDS, normalizeStaticDischargeFirstAnimationSeconds, type StaticDischargeStartingOrder } from "../../domain/logic/staticDischargeCycle";
import { normalizeExternalStatusTypes, type ExternalStatusType } from "../../domain/logic/uniqueStatusRules";
import { getWikiMeleeStanceCombo } from "../../domain/catalog/meleeStanceCombos";
import { getTargetProfileAssumptions, type OptimizeGoal, type BuildReasoning, type TargetProfileOverride } from "../../domain/logic/buildOptimizer";
import { normalizeElectricGasNeighborCounts, STANDARD_ENEMY_ARMOR_CAP, STATUS_DAMAGE_TYPES, type StatusDamageType } from "../../domain/logic/damageRuleset";
import { EXIMUS_BASE_OVERGUARD, applyEximusHealthBaseAdjustment, applyEximusShieldBaseAdjustment, applySteelPathStatMultiplier, enemyStatLevelMultiplier, getSteelPathEnemyLevel, scaleEnemyOverguard, scaleEnemyStat, type EnemyScalingFaction } from "../../domain/logic/enemyScaling";
import { buildCustomRivenEntry, customRivenSupportsWeapon, type CustomRivenRecord } from "../../domain/rivens";
import {
    countPolarityChanges,
    type CapacityConfig,
} from "../../domain/logic/capacityCalc";
import { useTrackerStore } from "../../store/store";
import { getPendingModBuilderTarget } from "../../store/starChartNav";
import { getHighestOwnedArcaneRankWithFallback, hasOwnedArcane } from "../../domain/logic/arcaneInventory";
import { getModRankInventorySnapshot } from "../../domain/logic/modInventory";
import { decodeEquipmentFeatures, type EquippedObservation } from "../../domain/account/equippedObservations";
import type { SavedBuild, SavedBuildPlannerConfig, SavedBuildTargetConfig } from "../../domain/models/userState";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { WorkspaceAction, WorkspaceSegmented, WorkspaceSegmentedButton } from "../../components/workspace/WorkspaceChrome";
import { InfoHint } from "../../ui/components/InfoHint";
import { getMissingModsGoalEntries } from "./modBuilderMissingModsGoal";
import { OptimizerResultCache, OptimizerWorkerPool } from "../../workers/optimizerWorkerPool";
import {
    SLOT_COUNT,
    EMPTY_COUNTS, EMPTY_MOD_RANKS, EMPTY_MOD_RANK_COUNTS, EMPTY_MOD_UNKNOWN_RANK_COUNTS,
    EMPTY_ARCANE_RANKS, EMPTY_CUSTOM_RIVENS, EMPTY_SAVED_BUILDS,
    applyWeaponConfig, getSelectedIncarnonTierCount,
    getHighestSelectedIncarnonTier, maxOptimizerFormaForWeapon,
    type BuildCfg, type DragSlotKind, type DragSlotRef, type ValenceElement,
} from "./modBuilderHelpers";
import {
    ModBuilderComparePanel,
    savedBuildToCompareSnapshot,
    type ModBuilderBuildSnapshot,
    type ModBuilderCompareContext,
} from "./modBuilderComparePanel";
import { buildExportPayload, disposeEncounterSimWorker } from "./modBuilderMath";
import {
    GoalChip, WeaponSelector, ExclusionList,
    SavedBuildsPanel, OwnedModsPanel, OwnedArcanesPanel,
} from "./modBuilderPanels";
import {
    ModBuilderAdvancedAnalysisSection,
    ModBuilderIncarnonModal,
    ModBuilderMathModal,
    ModBuilderSidebarSection,
} from "./modBuilderStatsSection";
import { useModBuilderCalculations } from "./modBuilderCalculationsHook";
import {
    cancelSharedOptimizerPool,
    disposeSharedOptimizerPool,
    resolveImportedWeaponUpgradeState,
    runBuildOptimization,
    type ImportedEquipmentFeaturesLike,
} from "./modBuilderOptimizeAction";
import { ModBuilderConditionalPanel } from "./modBuilderConditionalPanel";
import { ModBuilderWeaponConfigPanel } from "./modBuilderWeaponConfigPanel";
import { ModBuilderTargetPanel } from "./modBuilderTargetPanel";
import { ModBuilderSlotsSection } from "./modBuilderSlotsSection";
import { buildRouteHash } from "../../app/routeHash";
import { decodeSharedBuild, encodeSharedBuild, parseSharedBuildFromHash, type SharedBuildPayloadV1 } from "./modBuilderShare";
const EMPTY_ARCANE_RANK_COUNTS: Record<string, Record<string, number>> = {};
const EMPTY_ARCANE_UNKNOWN_RANK_COUNTS: Record<string, number> = {};
const EMPTY_GOALS: never[] = [];
const EMPTY_EQUIPPED: EquippedObservation[] = [];
const IMPORTED_WEAPON_HANDOFF_KEY = "tenno_imported_weapon_handoff_v1";

type ImportedSlotPolarity = { slot: number; polarity: string };


interface ImportedWeaponHandoffPayload {
    weaponPath?: string;
    itemType?: string;
    weaponUniqueName?: string;
    slotPolarities?: ImportedSlotPolarity[];
    polarized?: number;
    polarizedCount?: number;
    features?: number | ImportedEquipmentFeaturesLike;
}

function normalizeWeaponLotusPath(path: string | undefined): string {
    if (!path) return "";
    return path.replace(/^\/Lotus\/StoreItems\//, "/Lotus/");
}

function weaponMatchesImportedPath(entry: WeaponEntry, itemPath: string): boolean {
    const normalizedTarget = normalizeWeaponLotusPath(itemPath);
    if (!normalizedTarget) return false;
    return normalizeWeaponLotusPath(entry.uniqueName) === normalizedTarget ||
        normalizeWeaponLotusPath(entry.sourceUniqueName) === normalizedTarget;
}

function findWeaponForImportedPath(itemPath: string): WeaponEntry | undefined {
    const normalizedTarget = normalizeWeaponLotusPath(itemPath);
    if (!normalizedTarget) return undefined;
    const catalog = getWeaponCatalog();
    return catalog.find((entry) => normalizeWeaponLotusPath(entry.uniqueName) === normalizedTarget) ??
        catalog.find((entry) => normalizeWeaponLotusPath(entry.sourceUniqueName) === normalizedTarget);
}

function buildMainSlotPolaritiesFromImport(
    importedPolarities: readonly ImportedSlotPolarity[],
    defaultPols: readonly string[],
): { slotPols: string[]; exilusPolarity?: string; stancePolarity?: string; appliedSlotCount: number } {
    const nextPols = Array.from({ length: SLOT_COUNT }, (_, index) => defaultPols[index] ?? "");
    let appliedSlotCount = 0;
    let exilusPolarity: string | undefined;
    let stancePolarity: string | undefined;
    for (const entry of importedPolarities) {
        if (
            typeof entry?.slot !== "number" ||
            !Number.isInteger(entry.slot) ||
            typeof entry.polarity !== "string" ||
            entry.polarity.length === 0
        ) {
            continue;
        }
        if (entry.slot >= 0 && entry.slot < SLOT_COUNT) {
            nextPols[entry.slot] = entry.polarity;
            appliedSlotCount += 1;
        } else if (entry.slot === SLOT_COUNT) {
            exilusPolarity = entry.polarity;
            appliedSlotCount += 1;
        } else if (entry.slot === SLOT_COUNT + 1) {
            stancePolarity = entry.polarity;
            appliedSlotCount += 1;
        }
    }
    return { slotPols: nextPols, exilusPolarity, stancePolarity, appliedSlotCount };
}

export function ModBuilderController() {
    const masteryRank      = useTrackerStore(s => s.state.player.masteryRank) ?? 0;
    const inventoryArcaneRanks = useTrackerStore(s => s.state.inventory.arcaneRanks ?? EMPTY_ARCANE_RANKS);
    const inventoryArcaneRankCounts = useTrackerStore(s => s.state.inventory.arcaneRankCounts ?? EMPTY_ARCANE_RANK_COUNTS);
    const inventoryArcaneUnknownRankCounts = useTrackerStore(s => s.state.inventory.arcaneUnknownRankCounts ?? EMPTY_ARCANE_UNKNOWN_RANK_COUNTS);
    const inventoryCounts = useTrackerStore(s => s.state.inventory.counts ?? EMPTY_COUNTS);
    const inventoryModRanks = useTrackerStore(s => s.state.inventory.modRanks ?? EMPTY_MOD_RANKS);
    const inventoryModRankCounts = useTrackerStore(s => s.state.inventory.modRankCounts ?? EMPTY_MOD_RANK_COUNTS);
    const inventoryModUnknownRankCounts = useTrackerStore(s => s.state.inventory.modUnknownRankCounts ?? EMPTY_MOD_UNKNOWN_RANK_COUNTS);
    const inventoryCustomRivens = useTrackerStore(s => s.state.inventory.customRivens ?? EMPTY_CUSTOM_RIVENS);
    const savedBuilds = useTrackerStore(s => s.state.modBuilder?.savedBuilds ?? EMPTY_SAVED_BUILDS);
    const saveModBuild = useTrackerStore(s => s.saveModBuild);
    const goals = useTrackerStore(s => s.state.goals ?? EMPTY_GOALS);
    const accountEquipped = useTrackerStore(s => s.state.accountObservations?.equipped ?? EMPTY_EQUIPPED);
    const addGoalCatalog = useTrackerStore(s => s.addGoalCatalog);
    const setActivePage = useTrackerStore(s => s.setActivePage);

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
        if (goal === "meleeDps" && weapon && !meleeDpsGoalAvailable) {
            queueMicrotask(() => setGoal("burst"));
        }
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
        if (weapon) {
            queueMicrotask(() => setMeleeComboMultiplier((current) => clampMeleeComboMultiplier(weapon, current)));
        }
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
    useEffect(() => {
        const pending = getPendingModBuilderTarget();
        if (!pending) return;
        queueMicrotask(() => {
            selectEnemyProfile(pending.profileId);
            setEnemyCurrentLevel(pending.enemyLevel);
            setIsSteelPath(pending.steelPath);
        });
    }, [selectEnemyProfile]);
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
        queueMicrotask(() => setReasoningMath(null));
    }, [meleeDpsInputs]);
    const [showMathWindow, setShowMathWindow] = useState(false);
    const [tab, setTab]                = useState<"build"|"saves"|"owned"|"ownedArcanes"|"exclude">("build");
    const [optimizing, setOptimizing]  = useState(false);
    const [optimizerProgress, setOptimizerProgress] = useState<string | null>(null);
    const [optimizerNotice, setOptimizerNotice] = useState<string | null>(null);
    const [importedPolarityNotice, setImportedPolarityNotice] = useState<string | null>(null);
    const [importedPolarizedBaseline, setImportedPolarizedBaseline] = useState<{
        weaponUniqueName: string;
        baseMainPolarities: string[];
        formaCount: number;
    } | null>(null);
    const optimizerPoolRef = useRef<OptimizerWorkerPool | null>(null);
    const optimizerResultCacheRef = useRef<OptimizerResultCache | null>(null);
    const optimizerCancelledRef = useRef(false);
    const optimizerApplyingRef = useRef(false);
    const cancelOptimization = useCallback(() => {
        if (optimizerApplyingRef.current || (!optimizerPoolRef.current && !optimizing)) return;
        optimizerCancelledRef.current = true;
        cancelSharedOptimizerPool(new Error("Optimization cancelled."));
        optimizerPoolRef.current = null;
        setOptimizerProgress(null);
        setOptimizerNotice("Optimization cancelled.");
        setOptimizing(false);
    }, [optimizing]);
    const [copiedExport, setCopiedExport] = useState(false);
    const [sharingBuildImage, setSharingBuildImage] = useState(false);
    const [shareFeedback, setShareFeedback] = useState<string | null>(null);
    const [missingAddedNotice, setMissingAddedNotice] = useState<number | null>(null);
    const [showImportCode, setShowImportCode] = useState(false);
    const [showShareMenu, setShowShareMenu] = useState(false);
    const shareMenuRef = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        if (!showShareMenu) return;
        const onPointerDown = (event: PointerEvent) => {
            if (!shareMenuRef.current?.contains(event.target as Node)) {
                setShowShareMenu(false);
                setShowImportCode(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setShowShareMenu(false);
                setShowImportCode(false);
            }
        };
        document.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [showShareMenu]);
    const [importCode, setImportCode] = useState("");
    const [sharedBuild, setSharedBuild] = useState<SharedBuildPayloadV1 | null>(null);
    const [pendingSharedBuild, setPendingSharedBuild] = useState<SharedBuildPayloadV1 | null>(null);
    const [sharedBuildDismissed, setSharedBuildDismissed] = useState(false);
    const [compareOpen, setCompareOpen] = useState(false);
    const [selectedCompareBuildBId, setSelectedCompareBuildBId] = useState("");
    const [previousOptimizationSnapshot, setPreviousOptimizationSnapshot] = useState<ModBuilderBuildSnapshot | null>(null);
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
        disposeSharedOptimizerPool(new Error("Build optimizer was closed."));
        disposeEncounterSimWorker();
        optimizerPoolRef.current = null;
    }, []);

    useEffect(() => {
        queueMicrotask(() => {
            setBuildCfg((prev) => {
                if (prev.masteryRank === masteryRank) return prev;
                return { ...prev, masteryRank };
            });
        });
    }, [masteryRank]);

    useEffect(() => {
        const maxForWeapon = maxOptimizerFormaForWeapon(weapon);
        queueMicrotask(() => setMaxFormaAllowed((prev) => Math.min(Math.max(1, prev), maxForWeapon)));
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
        setPreviousOptimizationSnapshot(null);
        setCompareOpen(false);
        setImportedPolarityNotice(null);
        setImportedPolarizedBaseline(null);
    }

    function applyImportedPolaritiesForWeapon(
        targetWeapon: WeaponEntry,
        importedPolarities: readonly ImportedSlotPolarity[],
        importedPolarized?: number,
        importedFeatures?: number | ImportedEquipmentFeaturesLike,
    ) {
        const defaultPols = Array(SLOT_COUNT).fill("") as string[];
        targetWeapon.polarities.forEach((polarity, index) => {
            if (index < SLOT_COUNT) defaultPols[index] = polarity;
        });
        const {
            slotPols: nextPols,
            exilusPolarity: importedExilusPol,
            stancePolarity: importedStancePol,
            appliedSlotCount,
        } = importedPolarities.length > 0
            ? buildMainSlotPolaritiesFromImport(importedPolarities, defaultPols)
            : { slotPols: defaultPols, exilusPolarity: undefined, stancePolarity: undefined, appliedSlotCount: 0 };
        setSlotPols(nextPols);
        if (importedExilusPol) {
            setExilusPol(importedExilusPol);
        }
        if (importedStancePol && supportsStanceLikeMods(targetWeapon)) {
            setStancePol(importedStancePol);
        }
        setBuildCfg((prev) => {
            const resolved = resolveImportedWeaponUpgradeState({
                canOverLevel: targetWeapon.canOverLevel,
                currentWeaponRank: prev.weaponRank,
                currentHasCatalyst: prev.hasCatalyst,
                currentHasExilus: false,
                polarizedCount: importedPolarized,
                features: importedFeatures,
            });
            if (resolved.weaponRank === prev.weaponRank && resolved.hasCatalyst === prev.hasCatalyst) {
                return prev;
            }
            return {
                ...prev,
                weaponRank: resolved.weaponRank,
                hasCatalyst: resolved.hasCatalyst,
            };
        });
        const upgradeFlags = resolveImportedWeaponUpgradeState({
            canOverLevel: targetWeapon.canOverLevel,
            currentWeaponRank: 30,
            currentHasCatalyst: false,
            currentHasExilus: false,
            polarizedCount: importedPolarized,
            features: importedFeatures,
        });
        if (upgradeFlags.hasExilus) {
            setHasExilus(true);
        }
        const reportedForma = typeof importedPolarized === "number" && Number.isSafeInteger(importedPolarized) && importedPolarized >= 0
            ? importedPolarized
            : undefined;
        if (reportedForma !== undefined) {
            setImportedPolarizedBaseline({
                weaponUniqueName: targetWeapon.uniqueName,
                baseMainPolarities: [...nextPols],
                formaCount: reportedForma,
            });
            setMaxFormaAllowed((current) => Math.max(
                current,
                Math.min(maxOptimizerFormaForWeapon(targetWeapon), reportedForma),
            ));
        } else {
            setImportedPolarizedBaseline(null);
        }
        setReasoning(null);
        setReasoningMath(null);
        setShowMathWindow(false);
        const formaNote = reportedForma !== undefined ? ` (${reportedForma} Forma)` : "";
        setImportedPolarityNotice(
            importedPolarities.length > 0
                ? `Applied ${appliedSlotCount} imported slot ${appliedSlotCount === 1 ? "polarity" : "polarities"}${formaNote} for ${getWeaponDisplayName(targetWeapon)}.`
                : `Loaded ${getWeaponDisplayName(targetWeapon)} from Account Profile${formaNote}.`,
        );
    }

    function handleSelectWeapon(w: WeaponEntry) {
        setWeapon(w);
        resetBuildForWeapon(w, { resetConfig: true });
    }

    const matchedEquippedObservation = useMemo(() => {
        if (!weapon) return null;
        return accountEquipped.find(
            (obs) => obs.slot !== "suit" && weaponMatchesImportedPath(weapon, obs.itemType),
        ) ?? null;
    }, [weapon, accountEquipped]);
    const matchedImportedSlotPolarities = matchedEquippedObservation?.slotPolarities ?? [];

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
            <div className="text-[10px] font-semibold text-[color:var(--wf-text)]">Warframe Energy · Primary Overcharge</div>
            <div className="grid grid-cols-2 gap-2">
                <label className="block text-[9px] text-[color:var(--wf-text-muted)]">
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
                        className="mt-1 w-full rounded-md border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-disabled)]"
                    />
                </label>
                <label className="block text-[9px] text-[color:var(--wf-text-muted)]">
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
                        className="mt-1 w-full rounded-md border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-disabled)]"
                    />
                </label>
            </div>
            <p className="text-[9px] leading-relaxed text-[color:var(--wf-text-dim)]">At 90% current Energy, Primary Overcharge adds 35% of Max Energy as Multishot, up to its rank cap. This is a static scenario; energy use and regeneration during an encounter are not simulated. Both values are saved with this planner build.</p>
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
            queueMicrotask(() => setIncarnonPickerTier(null));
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
    const missingItems = useMemo(() => getMissingModsGoalEntries({
        slots,
        exilusMod,
        stanceMod,
        arcane: arcane1,
        inventory: {
            counts: inventoryCounts,
            modRanks: inventoryModRanks,
            arcaneRanks: inventoryArcaneRanks,
            arcaneRankCounts: inventoryArcaneRankCounts,
            arcaneUnknownRankCounts: inventoryArcaneUnknownRankCounts,
        },
        goals,
    }), [slots, exilusMod, stanceMod, arcane1, inventoryCounts, inventoryModRanks, inventoryArcaneRanks, inventoryArcaneRankCounts, inventoryArcaneUnknownRankCounts, goals]);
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
        const diffFromDefault = countPolarityChanges(defaults, current);
        if (importedPolarizedBaseline && importedPolarizedBaseline.weaponUniqueName === weapon.uniqueName) {
            const extraMainChanges = countPolarityChanges(importedPolarizedBaseline.baseMainPolarities, slotPols);
            const extraStanceChanges = includesStance ? countPolarityChanges([weapon.stancePolarity ?? ""], [stancePol]) : 0;
            const extraExilusChanges = includesExilus ? countPolarityChanges([""], [exilusPol]) : 0;
            return Math.max(diffFromDefault, importedPolarizedBaseline.formaCount + extraMainChanges + extraStanceChanges + extraExilusChanges);
        }
        return diffFromDefault;
    }, [weapon, slotPols, stancePol, exilusPol, hasExilus, exilusMod, importedPolarizedBaseline]);

    const buildExportArgs = useMemo(() => ({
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
        precomputedExpectedKillRatePerSecond: null as number | null,
    }), [
        weapon, selectedAttackIdx, goal, conditionalState, factionOn, faction, targetProfileOverride, targetStatusImmunities, meleeDpsInputs, buildCfg, includeArcaneStats, warframeArmor, warframeMaxEnergy, warframeEnergyPercent,
        slots, ranks, slotPols, stanceMod, stanceRank, stancePol, formaCount, hasExilus, exilusMod, exilusRank, exilusPol, arcane1, arcane1Rank,
        optimizeMode, respectCap, allowNonMax, onlyOwned, allowCatalyst, allowForma, maxFormaAllowed, optExilus, optArcane,
        compatMods, weaponArcanes, ownedSet, ownedModMaxRankByUniqueName, ownedModRankCountsByUniqueName,
        ownedModUnknownRankCountsByUniqueName, ownedArcaneUniqueNames, ownedArcaneMaxRankByUniqueName, excluded,
    ]);

    const [deferredBuildExportEntry, setDeferredBuildExportEntry] = useState<{
        args: typeof buildExportArgs;
        payload: ReturnType<typeof buildExportPayload>;
    } | null>(null);
    useEffect(() => {
        const currentArgs = buildExportArgs;
        let timer: number | null = null;
        const raf = window.requestAnimationFrame(() => {
            timer = window.setTimeout(() => {
                setDeferredBuildExportEntry({
                    args: currentArgs,
                    payload: buildExportPayload(currentArgs),
                });
            }, 40);
        });
        return () => {
            window.cancelAnimationFrame(raf);
            if (timer !== null) window.clearTimeout(timer);
        };
    }, [buildExportArgs]);
    const currentBuildExport =
        deferredBuildExportEntry?.args === buildExportArgs
            ? deferredBuildExportEntry.payload
            : weapon
              ? deferredBuildExportEntry?.payload ?? null
              : null;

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

    function currentSharedPayload(): SharedBuildPayloadV1 | null {
        if (!weapon) return null;
        return {
            v: 1, w: weapon.uniqueName, a: selectedAttackIdx, c: buildCfg.hasCatalyst, e: hasExilus,
            ve: weapon.isProgenitorWeapon ? buildCfg.valenceElement : undefined,
            vb: weapon.isProgenitorWeapon ? buildCfg.valenceBonusPct : undefined,
            inc: Object.keys(buildCfg.incarnonSelectedOptionsByTier).length > 0
                ? Object.fromEntries(Object.entries(buildCfg.incarnonSelectedOptionsByTier).map(([tier, option]) => [String(tier), option]))
                : undefined,
            sp: [...slotPols],
            ms: slots.map((mod, index) => mod ? [mod.uniqueName, ranks[index] ?? mod.fusionLimit] : null),
            st: stanceMod ? [stanceMod.uniqueName, stanceRank] : null,
            ex: exilusMod ? [exilusMod.uniqueName, exilusRank] : null,
            ar: arcane1 ? [arcane1.uniqueName, arcane1Rank] : null,
            f: factionOn ? faction : undefined, el: enemyCurrentLevel, spMode: isSteelPath, obj: goal,
        };
    }

    async function handleCopyShareLink() {
        const payload = currentSharedPayload();
        if (!payload) return;
        try {
            const code = await encodeSharedBuild(payload);
            const href = `${window.location.origin}${window.location.pathname}${window.location.search}${buildRouteHash("build_planner", { b: code })}`;
            await navigator.clipboard.writeText(href);
            setShareFeedback("Link copied");
        } catch {
            setShareFeedback("Unable to copy link");
        }
        setTimeout(() => setShareFeedback(null), 2200);
    }

    async function handleImportCode() {
        const raw = importCode.trim();
        if (!raw) return;
        const code = parseSharedBuildFromHash(raw.includes("#") ? raw.slice(raw.indexOf("#")) : raw) ?? raw;
        const payload = await decodeSharedBuild(code);
        if (!payload) { setShareFeedback("Invalid share code"); return; }
        const nextWeapon = getWeaponCatalog().find((entry) => entry.uniqueName === payload.w);
        if (!nextWeapon) { setShareFeedback("Shared weapon is unavailable"); return; }
        setSharedBuild(payload); setSharedBuildDismissed(false); setPendingSharedBuild(payload);
        setWeapon(nextWeapon); resetBuildForWeapon(nextWeapon, { resetConfig: true });
        setShowImportCode(false); setImportCode("");
    }

    useEffect(() => {
        const hydrateFromSharedHash = (): boolean => {
            const code = parseSharedBuildFromHash(window.location.hash);
            if (!code) return false;
            void decodeSharedBuild(code).then((payload) => {
                if (!payload) return;
                const nextWeapon = getWeaponCatalog().find((entry) => entry.uniqueName === payload.w);
                if (!nextWeapon) return;
                queueMicrotask(() => {
                    setSharedBuild(payload); setPendingSharedBuild(payload);
                    setWeapon(nextWeapon); resetBuildForWeapon(nextWeapon, { resetConfig: true });
                });
            });
            return true;
        };
        const onHashChange = () => {
            hydrateFromSharedHash();
        };
        window.addEventListener("hashchange", onHashChange);
        const cleanup = () => window.removeEventListener("hashchange", onHashChange);
        if (hydrateFromSharedHash()) {
            return cleanup;
        }
        let rawHandoff: string | null = null;
        try {
            rawHandoff = window.sessionStorage.getItem(IMPORTED_WEAPON_HANDOFF_KEY);
            if (rawHandoff !== null) {
                window.sessionStorage.removeItem(IMPORTED_WEAPON_HANDOFF_KEY);
            }
        } catch {
            return cleanup;
        }
        if (!rawHandoff) return cleanup;
        let parsed: ImportedWeaponHandoffPayload | null = null;
        try {
            const value = JSON.parse(rawHandoff) as unknown;
            if (value && typeof value === "object") {
                parsed = value as ImportedWeaponHandoffPayload;
            }
        } catch {
            return cleanup;
        }
        const targetPath = parsed?.weaponPath ?? parsed?.itemType ?? parsed?.weaponUniqueName;
        if (!targetPath) return cleanup;
        const matchedWeapon = findWeaponForImportedPath(targetPath);
        if (!matchedWeapon) return cleanup;
        const storeEquipped = useTrackerStore.getState().state.accountObservations?.equipped ?? [];
        const fallbackObs = storeEquipped.find(
            (obs) => obs.slot !== "suit" && weaponMatchesImportedPath(matchedWeapon, obs.itemType),
        );
        const polarities = Array.isArray(parsed?.slotPolarities) && parsed.slotPolarities.length > 0
            ? parsed.slotPolarities
            : (fallbackObs?.slotPolarities ?? []);
        const polarized = typeof parsed?.polarizedCount === "number"
            ? parsed.polarizedCount
            : typeof parsed?.polarized === "number"
                ? parsed.polarized
                : fallbackObs?.polarized;
        const features = parsed?.features !== undefined ? parsed.features : fallbackObs?.features;
        queueMicrotask(() => {
            setWeapon(matchedWeapon);
            resetBuildForWeapon(matchedWeapon, { resetConfig: true });
            applyImportedPolaritiesForWeapon(matchedWeapon, polarities, polarized, features);
        });
        return cleanup;
    }, []);

    useEffect(() => {
        if (!pendingSharedBuild || !weapon || pendingSharedBuild.w !== weapon.uniqueName) return;
        const payload = pendingSharedBuild;
        queueMicrotask(() => {
            setSlots(payload.ms.map((slot) => slot ? compatMods.find((mod) => mod.uniqueName === slot[0]) ?? null : null).concat(Array(SLOT_COUNT).fill(null)).slice(0, SLOT_COUNT));
            setRanks(payload.ms.map((slot) => slot?.[1] ?? 0).concat(Array(SLOT_COUNT).fill(0)).slice(0, SLOT_COUNT));
            setSlotPols((payload.sp ?? []).concat(Array(SLOT_COUNT).fill("")).slice(0, SLOT_COUNT));
            setBuildCfg((current) => ({ ...current, hasCatalyst: payload.c, valenceElement: payload.ve as ValenceElement | undefined ?? current.valenceElement, valenceBonusPct: payload.vb ?? current.valenceBonusPct, incarnonSelectedOptionsByTier: Object.fromEntries(Object.entries(payload.inc ?? {}).map(([tier, option]) => [Number(tier), option])), incarnonUnlockedTier: Object.keys(payload.inc ?? {}).reduce((highest, tier) => Math.max(highest, Number(tier)), 0) }));
            if (payload.st !== undefined) {
                const slot = payload.st;
                const stance = slot ? stanceMods.find(mod => mod.uniqueName === slot[0]) ?? null : null;
                setStanceMod(stance);
                setStanceRank(slot && stance ? Math.min(slot[1], stance.fusionLimit) : 0);
            }
            setHasExilus(payload.e);
            const exilus = payload.ex ? compatMods.find((mod) => mod.uniqueName === payload.ex?.[0]) ?? null : null;
            setExilusMod(exilus); setExilusRank(exilus ? payload.ex?.[1] ?? exilus.fusionLimit : 0);
            const arcane = payload.ar ? weaponArcanes.find((entry) => entry.uniqueName === payload.ar?.[0]) ?? null : null;
            setArcane1(arcane); setArcane1Rank(arcane ? payload.ar?.[1] ?? 0 : 0);
            if (payload.f) { setFactionOn(true); setFaction(payload.f); }
            if (Number.isInteger(payload.el)) setEnemyCurrentLevel(Math.max(1, Math.min(9999, payload.el ?? 30)));
            setIsSteelPath(payload.spMode === true);
            if (["burst", "scaling", "timeToKill", "windowDps", "meleeDps", "tennokaiDps", "vileDischargeDps"].includes(payload.obj ?? "")) setGoal(payload.obj as OptimizeGoal);
            setPendingSharedBuild(null);
        });
    }, [pendingSharedBuild, weapon, compatMods, stanceMods, weaponArcanes]);

    function clearSharedBuildQuery() {
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}${buildRouteHash("build_planner")}`);
    }

    function saveSharedBuildCopy() {
        if (!weapon) return;
        saveModBuild({
            id: crypto.randomUUID(), name: `${getWeaponDisplayName(weapon)} Shared Copy`, weaponUniqueName: weapon.uniqueName, weaponName: getWeaponDisplayName(weapon),
            slotModUniqueNames: slots.map((mod) => mod?.uniqueName ?? ""), slotRanks: [...ranks], slotPolarities: [...slotPols],
            stanceModUniqueName: stanceMod?.uniqueName, stanceRank, stancePol,
            weaponRank: buildCfg.weaponRank, hasCatalyst: buildCfg.hasCatalyst,
            valenceBonusPct: weapon.isProgenitorWeapon ? buildCfg.valenceBonusPct : undefined,
            valenceElement: weapon.isProgenitorWeapon ? buildCfg.valenceElement : undefined,
            incarnonUnlockedTier: getIncarnonRecordForWeapon(weapon) ? buildCfg.incarnonUnlockedTier : undefined,
            incarnonSelectedOptionsByTier: getIncarnonRecordForWeapon(weapon) ? buildCfg.incarnonSelectedOptionsByTier : undefined,
            hasExilus, exilusModUniqueName: exilusMod?.uniqueName, exilusRank, exilusPol,
            arcane1UniqueName: arcane1?.uniqueName, arcane1Rank, plannerConfig: savedPlannerConfig, createdAt: new Date().toISOString(),
        });
    }

    function captureActiveSnapshot(label = "Current Active Build", id = "active"): ModBuilderBuildSnapshot {
        return {
            id,
            label,
            slots: [...slots],
            ranks: [...ranks],
            slotPols: [...slotPols],
            stanceMod,
            stanceRank,
            stancePol,
            hasExilus,
            exilusMod,
            exilusRank,
            exilusPol,
            arcane1,
            arcane1Rank,
            buildCfg: {
                ...buildCfg,
                incarnonSelectedOptionsByTier: { ...buildCfg.incarnonSelectedOptionsByTier },
            },
        };
    }

    function applyBuildSnapshot(snapshot: ModBuilderBuildSnapshot) {
        setSlots([...snapshot.slots]);
        setRanks([...snapshot.ranks]);
        setSlotPols([...snapshot.slotPols]);
        setStanceMod(snapshot.stanceMod);
        setStanceRank(snapshot.stanceRank);
        setStancePol(snapshot.stancePol);
        setHasExilus(snapshot.hasExilus);
        setExilusMod(snapshot.exilusMod);
        setExilusRank(snapshot.exilusRank);
        setExilusPol(snapshot.exilusPol);
        setArcane1(snapshot.arcane1);
        setArcane1Rank(snapshot.arcane1Rank);
        setBuildCfg({
            ...snapshot.buildCfg,
            incarnonSelectedOptionsByTier: { ...snapshot.buildCfg.incarnonSelectedOptionsByTier },
        });
        setReasoning(null);
        setReasoningMath(null);
        setShowMathWindow(false);
    }

    function swapCompareSnapshot(buildB: ModBuilderBuildSnapshot) {
        const currentAsPrevious = captureActiveSnapshot("Swapped Active Build", "previous-optimization");
        applyBuildSnapshot(buildB);
        setPreviousOptimizationSnapshot(currentAsPrevious);
        setSelectedCompareBuildBId(currentAsPrevious.id);
    }

    function handleUndoOptimization() {
        if (!previousOptimizationSnapshot) return;
        applyBuildSnapshot(previousOptimizationSnapshot);
        setPreviousOptimizationSnapshot(null);
        setOptimizerNotice("Reverted to previous build before optimization.");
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
        queueMicrotask(() => {
            setStanceMod(fixedStanceMod);
            setStanceRank(fixedStanceMod.fusionLimit);
        });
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

    const {
        allSlotsForCap,
        allRanksForCap,
        activeBuildEffects,
        activeEnergyChannelBonusDamagePerEnergy,
        activeEnergyChannelMaximumBonusDamage,
        activeAvengingTruthDamageAbsorptionFraction,
        activeFluxOverdriveMaximumOscillatingStatusChancePercent,
        activeAccuracyAffectingEffect,
        activeSentientBarrageSelected,
        activeOverpressuredRoundsSelected,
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
        activeAttackDpsUnavailable,
        activeNonSentientAttackDpsUnavailable,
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
    } = useModBuilderCalculations({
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
    });

    const displayedMath = (reasoningContextAtOptimization === currentReasoningContextKey ? reasoningMath : null) ?? currentBuildExportWithScoreContext?.math ?? null;
    const [studioTab, setStudioTab] = useState<"slots" | "stats" | "target" | "saved">("slots");

    useEffect(() => {
        if (activeFluxOverdriveMaximumOscillatingStatusChancePercent <= 0) return;
        queueMicrotask(() => {
            setFluxOverdriveOscillatingStatusChancePercent((current) => normalizeFluxOverdriveOscillatingStatusChancePercent(
                Math.min(current, activeFluxOverdriveMaximumOscillatingStatusChancePercent),
            ));
        });
    }, [activeFluxOverdriveMaximumOscillatingStatusChancePercent]);

    useEffect(() => {
        if (goal === "tennokaiDps" && weapon && !tennokaiGoalAvailable) {
            queueMicrotask(() => setGoal("burst"));
        }
    }, [goal, weapon, tennokaiGoalAvailable]);

    useEffect(() => {
        if (goal === "vileDischargeDps" && weapon && !vileDischargeGoalAvailable) {
            queueMicrotask(() => setGoal("burst"));
        }
    }, [goal, weapon, vileDischargeGoalAvailable]);

    const compareContext = useMemo<ModBuilderCompareContext | null>(() => {
        if (!weapon) return null;
        return {
            weapon,
            selectedAttackIdx,
            includeArcaneStats,
            warframeArmor,
            arcaneEnergyContext,
            factionOn,
            faction,
            targetProfileOverride,
            conditionalState,
            targetStatusImmunities,
            externalStatusTypeCount,
            externalStatusTypes,
            scoreUnavailable: activeAttackDpsUnavailable,
            sustainedUnavailable: activeSustainedDpsUnavailable,
            finiteUnavailable: Boolean(activeAttackDpsUnavailable || activeSustainedDpsUnavailable),
        };
    }, [
        weapon, selectedAttackIdx, includeArcaneStats, warframeArmor, arcaneEnergyContext,
        factionOn, faction, targetProfileOverride, conditionalState, targetStatusImmunities,
        externalStatusTypeCount, externalStatusTypes, activeAttackDpsUnavailable, activeSustainedDpsUnavailable,
    ]);

    const compareCandidatesB = useMemo<ModBuilderBuildSnapshot[]>(() => {
        if (!weapon) return [];
        const list: ModBuilderBuildSnapshot[] = [];
        if (previousOptimizationSnapshot) list.push(previousOptimizationSnapshot);
        for (const build of savedBuilds) {
            if (build.weaponUniqueName !== weapon.uniqueName) continue;
            list.push(savedBuildToCompareSnapshot(build, weapon, compatMods, stanceMods, weaponArcanes, masteryRank, buildCfg));
        }
        return list;
    }, [weapon, previousOptimizationSnapshot, savedBuilds, compatMods, stanceMods, weaponArcanes, masteryRank, buildCfg]);

    async function handleOptimize() {
        if (!weapon) return;
        if (!optimizerResultCacheRef.current) optimizerResultCacheRef.current = new OptimizerResultCache();
        await runBuildOptimization({
            weapon,
            selectedAttackIdx,
            goal,
            battacorAltFireChargeCount,
            vileDischargeGoalAvailable,
            selectedAttackOutOfRange,
            onlyOwned,
            ownedSet,
            ownedModMaxRankByUniqueName,
            ownedModRankCountsByUniqueName,
            ownedArcaneUniqueNames,
            ownedArcaneMaxRankByUniqueName,
            meleeDpsGoalAvailable,
            meleeDpsInputs,
            useCustomTargetStats,
            customTargetStats,
            optimizerInputSignature,
            optimizerResultCacheRef,
            optimizerPoolRef,
            optimizerCancelledRef,
            optimizerApplyingRef,
            optimizerInputSignatureRef,
            optimizeMode,
            optArcane,
            optExilus,
            slots,
            ranks,
            slotPols,
            hasExilus,
            exilusMod,
            exilusRank,
            exilusPol,
            includeArcaneStats,
            arcane1,
            arcane1Rank,
            warframeArmor,
            warframeMaxEnergy,
            warframeEnergyPercent,
            arcaneEnergyContext,
            allowForma,
            maxFormaAllowed,
            formaCount,
            stanceMod,
            stanceRank,
            stancePol,
            stanceMods,
            compatMods,
            excluded,
            allowNonMax,
            allowCatalyst,
            factionOn,
            faction,
            targetProfileOverride,
            conditionalState,
            capacityCfg,
            buildCfg,
            incarnonRecord,
            currentReasoningContextKey,
            externalStatusTypeCount,
            externalStatusTypes,
            targetStatusImmunities,
            setOptimizerNotice,
            setOptimizerProgress,
            setOptimizing,
            setStanceMod,
            setStanceRank,
            setStancePol,
            setBuildCfg,
            setHasExilus,
            setExilusMod,
            setExilusRank,
            setExilusPol,
            setSlots,
            setRanks,
            setSlotPols,
            setArcane1,
            setArcane1Rank,
            setReasoning,
            setReasoningContextAtOptimization,
            setReasoningMath,
            captureBeforeApply: () => {
                const snapshot = captureActiveSnapshot("Previous Build (Pre-Optimize)", "previous-optimization");
                setPreviousOptimizationSnapshot(snapshot);
                setSelectedCompareBuildBId(snapshot.id);
            },
        });
    }

    function handleLoadBuild(build: SavedBuild) {
        if (!weapon) return;
        const mods = build.slotModUniqueNames.map(un => compatMods.find(m => m.uniqueName === un) ?? null);
        const ns   = [...mods, ...Array(SLOT_COUNT).fill(null)].slice(0, SLOT_COUNT) as (ModEntry | null)[];
        setImportedPolarityNotice(null);
        setImportedPolarizedBaseline(null);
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
        <div className="min-w-0 max-w-full space-y-3 overflow-x-clip">
            {sharedBuild && !sharedBuildDismissed && weapon && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3 text-sm text-[color:var(--wf-text)]">
                    <span>Viewing shared build ({getWeaponDisplayName(weapon)})</span>
                    <span className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => { setSharedBuildDismissed(true); clearSharedBuildQuery(); }} className="rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-1.5 text-xs hover:bg-[color:var(--wf-hover)]">Dismiss</button>
                        <button type="button" onClick={() => { saveSharedBuildCopy(); setSharedBuildDismissed(true); clearSharedBuildQuery(); }} className="rounded-lg border border-[color:var(--wf-accent-primary)] px-3 py-1.5 text-xs text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)]">Save Copy to My Builds</button>
                    </span>
                </div>
            )}
            <div className="sticky top-0 z-20 grid min-w-0 grid-cols-2 gap-2 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2 backdrop-blur sm:grid-cols-4">
                <div className="flex min-w-0 items-center gap-2 rounded-xl bg-[color:var(--wf-surface-soft)] px-2.5 py-2">
                    {weapon ? (
                        <CatalogThumb
                            catalogId={`items:${weapon.sourceUniqueName ?? weapon.uniqueName}`}
                            name={getWeaponDisplayName(weapon)}
                            size="xs"
                        />
                    ) : null}
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-[9px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Weapon</div>
                        <div className="truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">{weapon ? getWeaponDisplayName(weapon) : "Select weapon"}</div>
                    </div>
                </div>
                <div className="min-w-0 rounded-xl bg-[color:var(--wf-surface-soft)] px-2.5 py-2">
                    <div className="truncate text-[9px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Burst DPS</div>
                    <div className="truncate font-mono text-xs font-semibold text-[color:var(--wf-accent-text)]">{activeMetrics && !activeAttackDpsUnavailable ? fmt(activeMetrics.burstDPS) : "—"}</div>
                </div>
                <div className="min-w-0 rounded-xl bg-[color:var(--wf-surface-soft)] px-2.5 py-2">
                    <div className="truncate text-[9px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Sustained DPS</div>
                    <div className="truncate font-mono text-xs font-semibold text-[color:var(--wf-accent-teal)]">{activeMetrics && !activeSustainedDpsUnavailable ? fmt(finiteMetrics?.sustainedDPS ?? activeMetrics.sustainedDPS) : "—"}</div>
                </div>
                <div className="min-w-0 rounded-xl bg-[color:var(--wf-surface-soft)] px-2.5 py-2">
                    <div className="truncate text-[9px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Expected TTK</div>
                    <div className="truncate font-mono text-xs font-semibold text-[color:var(--wf-warning)]">{activeTargetEncounter?.timeToKillSeconds != null ? `${fmt(activeTargetEncounter.timeToKillSeconds, 2)}s` : "—"}</div>
                </div>
            </div>
            {/* Compact Build Studio navigation. The legacy workspace tabs remain available below for
                saved-build and inventory workflows; these four tabs keep the responsive studio focused. */}
            <nav aria-label="Build Studio sections" className="grid grid-cols-4 gap-1 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-1 lg:hidden">
                {(["slots", "stats", "target", "saved"] as const).map((section) => (
                    <button
                        key={section}
                        type="button"
                        onClick={() => {
                            setStudioTab(section);
                            if (section === "saved") setTab("saves");
                            else setTab("build");
                            if (section === "target") setShowOptimizeOptions(true);
                        }}
                        aria-current={studioTab === section ? "page" : undefined}
                        className={["min-h-10 rounded-xl px-2 py-2 text-[11px] font-semibold capitalize transition-colors",
                            studioTab === section
                                ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                : "text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"].join(" ")}
                    >
                        {section === "slots" ? "Slots" : section === "stats" ? "Stats" : section === "target" ? "Target" : "Saved"}
                    </button>
                ))}
            </nav>
            <nav aria-label="Build Studio sections" className="hidden items-center gap-1 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-1 lg:flex">
                {(["slots", "stats", "target", "saved"] as const).map((section) => (
                    <button
                        key={section}
                        type="button"
                        onClick={() => {
                            setStudioTab(section);
                            if (section === "saved") setTab("saves");
                            else setTab("build");
                            if (section === "target") setShowOptimizeOptions(true);
                        }}
                        aria-current={studioTab === section ? "page" : undefined}
                        className={["rounded-xl px-3 py-1.5 text-[11px] font-semibold transition-colors",
                            studioTab === section
                                ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                : "text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"].join(" ")}
                    >
                        {section === "slots" ? "Slots" : section === "stats" ? "Stats & Math" : section === "target" ? "Target & Conditionals" : "Saved & Exclusions"}
                    </button>
                ))}
            </nav>
            {/* Legacy workspace tabs remain available for ownership and exclusion management. */}
            <WorkspaceSegmented className="flex-wrap">
                {(["build","saves","owned","ownedArcanes","exclude"] as const).map(t => (
                    <WorkspaceSegmentedButton key={t} onClick={() => (weapon || t === "build") && setTab(t)}
                        active={tab === t}
                        disabled={!weapon && t !== "build"}
                        className={["rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors",
                            tab === t ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-surface-1)]",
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
                hasExilus={hasExilus} onLoad={handleLoadBuild}
                onCompareWithActive={(build) => {
                    setSelectedCompareBuildBId(`saved:${build.id}`);
                    setCompareOpen(true);
                    setTab("build");
                }} />}
            {weapon && tab === "exclude" && <ExclusionList weapon={weapon} allMods={compatMods} excluded={excluded} onToggle={toggleExclude} />}

            {tab === "build" && (
                <>
                            <div className="min-w-0 overflow-visible">
                                <div className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-4 py-3">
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
                                                                    : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                                                            ].join(" ")}
                                                            title="Marks whether this weapon already has an Orokin Catalyst installed."
                                                        >
                                                            Catalyst
                                                        </button>
                                                    )}
                                                {weapon && formaCount > 0 && (
                                                    <span className="rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-[10px] uppercase tracking-wide text-[color:var(--wf-text)]">
                                                        {formaCount} forma
                                                    </span>
                                                )}
                                                {weapon && matchedEquippedObservation && (
                                                    matchedImportedSlotPolarities.length > 0 ||
                                                    (typeof matchedEquippedObservation.polarized === "number" && matchedEquippedObservation.polarized > 0) ||
                                                    decodeEquipmentFeatures(matchedEquippedObservation.features).hasCatalystOrReactor ||
                                                    decodeEquipmentFeatures(matchedEquippedObservation.features).hasExilusAdapter
                                                ) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => applyImportedPolaritiesForWeapon(
                                                            weapon,
                                                            matchedImportedSlotPolarities,
                                                            matchedEquippedObservation.polarized,
                                                            matchedEquippedObservation.features,
                                                        )}
                                                        className="min-h-11 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-[11px] font-medium text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-0"
                                                        title="Apply slot polarities, rank cap, and upgrade adapters from your imported equipped preset."
                                                    >
                                                        {matchedImportedSlotPolarities.length > 0
                                                            ? `Apply Imported Polarities (${matchedImportedSlotPolarities.length} ${matchedImportedSlotPolarities.length === 1 ? "slot" : "slots"})`
                                                            : "Apply Imported Upgrades"}
                                                    </button>
                                                )}
                                            </div>
                                            {importedPolarityNotice && (
                                                <div role="status" className="mt-1.5 text-[11px] text-[color:var(--wf-accent-text)]">
                                                    {importedPolarityNotice}
                                                </div>
                                            )}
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
                                                <div className="basis-full flex items-center justify-end gap-1 text-[10px] text-amber-300">
                                                    <span className="rounded-full border border-amber-700/50 px-2 py-0.5">Auto-spool timing N/A</span>
                                                    <InfoHint label="Auto-spool timing details">Finite timing, Expected TTK, and 5s Avg DPS are unavailable because this attack's full per-shot spool behavior is not modeled. Steady-state stats still use the fully spooled Arsenal rate. <a href={weapon.attacks[selectedAttackIdx].autoSpoolTimingLimitation?.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">Wiki source</a></InfoHint>
                                                </div>
                                            )}
                                            {weapon?.attacks[selectedAttackIdx]?.modelLimitation && (
                                                <div className="basis-full flex items-center justify-end gap-1 text-[10px] text-amber-300">
                                                    <span className="rounded-full border border-amber-700/50 px-2 py-0.5">Limited model</span>
                                                    <InfoHint label="Limited model details">{activePelletHitEstimateEnabled && activeMetrics?.modded.pelletHitEstimate
                                                        ? `Experimental single-target estimate: ${fmt(activeMetrics.modded.pelletHitEstimate.nominalExpectedHits, 2)} expected pellet hits (${fmt(activeMetrics.modded.pelletHitEstimate.minimumExpectedHits, 2)}–${fmt(activeMetrics.modded.pelletHitEstimate.maximumExpectedHits, 2)} across the entered spread endpoints) from ${fmt(activeMetrics.modded.pelletHitEstimate.pelletsFired, 2)} pellets. ${activeOverpressuredBurstSnapshotApplies ? "The user-entered post-Rifle-kill spread snapshot and this rank's sourced Falloff Distance bonus affect one Buckshot event in manual Burst only; the prior Rifle kill, one-shot buff consumption, and repeat-fire timeline are not simulated, and finite TTK / 5s Avg DPS remain unavailable. " : "The midpoint cone drives manual damage/TTK/DPS estimates. "}Target overlap is not calibrated to gameplay. Area coverage remains unscored and Auto Optimize stays unavailable.`
                                                        : `${weapon.attacks[selectedAttackIdx].modelLimitation?.reason ?? "This attack has a limited model."} Component/source-row statistics below are reference values only; ${activeMetrics?.modded.ammoGateSatisfied === false ? "the magazine gate allows no release, so scored target damage and DPS are zero; finite TTK remains unavailable." : "target damage, DPS, and TTK scores are unavailable for this mode."} ${weapon.attacks[selectedAttackIdx].pelletSpreadCone
                                                            ? activeAccuracyAffectingEffect
                                                                ? "An equipped accuracy-affecting effect disables the experimental pellet estimate. "
                                                                : activeUnsupportedSpreadModifier
                                                                    ? "An equipped spread modifier with unknown numeric behavior disables the experimental pellet estimate. "
                                                                    : "Enter both attack distance and target radius to enable the experimental single-target estimate. "
                                                            : ""}Auto Optimize is unavailable for this mode.`} {" "}<a href={weapon.attacks[selectedAttackIdx].modelLimitation?.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">Wiki source</a></InfoHint>
                                                </div>
                                            )}
                                            {weapon?.attacks[selectedAttackIdx]?.ammoGate && activeMetrics && (
                                                <div className={`basis-full flex items-center justify-end gap-1 text-[10px] ${activeMetrics.modded.ammoGateSatisfied ? "text-sky-300" : "text-rose-300"}`}>
                                                    <span className={`rounded-full border px-2 py-0.5 ${activeMetrics.modded.ammoGateSatisfied ? "border-sky-700/50" : "border-amber-700/50 text-amber-300"}`}>
                                                        {activeMetrics.modded.ammoGateSatisfied ? `Mag gate (${fmt(activeMetrics.modded.shotsPerMag, 0)} shots)` : "Mag gate unmet"}
                                                    </span>
                                                    <InfoHint label="Magazine gate details">{activeMetrics.modded.ammoGateSatisfied
                                                        ? `This attack requires at least ${fmt(weapon.attacks[selectedAttackIdx].ammoGate?.minimumMagazineAmmoToFire ?? 0, 0)} rounds loaded. At ${fmt(activeMetrics.modded.magazineSize, 0)} rounds, it can fire ${fmt(activeMetrics.modded.shotsPerMag, 0)} times before reaching the trigger floor.`
                                                        : `This attack needs at least ${fmt(weapon.attacks[selectedAttackIdx].ammoGate?.minimumMagazineAmmoToFire ?? 0, 0)} rounds loaded, but the current magazine holds ${fmt(activeMetrics.modded.magazineSize, 0)}. No attack is available at this capacity, so target damage and DPS scoring are zero; per-release damage stats remain theoretical.`} Ammo-efficiency effects reduce modeled ammo spent per release; the Wiki does not say whether they also lower this trigger threshold, so the planner keeps the {fmt(weapon.attacks[selectedAttackIdx].ammoGate?.minimumMagazineAmmoToFire ?? 0, 0)}-round gate fixed. {" "}<a href={weapon.attacks[selectedAttackIdx].ammoGate?.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">Wiki source</a></InfoHint>
                                                </div>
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
                                            {missingItems.length > 0 && (
                                                <WorkspaceAction
                                                    className="rounded-full border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-[11px] font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                                    onClick={() => {
                                                        for (const item of missingItems) addGoalCatalog(item.catalogId, 1, item.kind);
                                                        setMissingAddedNotice(missingItems.length);
                                                    }}
                                                    title="Add unowned slotted mods and arcanes to active goals"
                                                >
                                                    Add {missingItems.length} Missing to Goals
                                                </WorkspaceAction>
                                            )}
                                            {missingAddedNotice !== null && (
                                                <span role="status" className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                    Added {missingAddedNotice} to Goals · <button type="button" className="text-[color:var(--wf-accent-text)] underline underline-offset-2" onClick={() => setActivePage("goals")}>Open Goals</button>
                                                </span>
                                            )}
                                            <button
                                                onClick={() => setShowOptimizeOptions(v => !v)}
                                                className="rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-[11px] text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]"
                                            >
                                                Options {showOptimizeOptions ? "▴" : "▾"}
                                            </button>
                                            <div className="flex flex-wrap items-center gap-1 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-0.5">
                                                <button
                                                    type="button"
                                                    onClick={() => setOnlyOwned(true)}
                                                    aria-pressed={onlyOwned}
                                                    className={"rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors " + (onlyOwned ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]")}
                                                >
                                                    My Owned Mods &amp; Ranks
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setOnlyOwned(false)}
                                                    aria-pressed={!onlyOwned}
                                                    className={"rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors " + (!onlyOwned ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]")}
                                                >
                                                    Theorycraft Max
                                                </button>
                                            </div>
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
                                                        <option value="optimize" className="bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-strong)]">Optimize</option>
                                                        <option value="fill" className="bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-strong)]">Fill & Optimize</option>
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
                                                type="button"
                                                onClick={() => setCompareOpen((open) => !open)}
                                                disabled={!weapon}
                                                aria-pressed={compareOpen}
                                                className={"rounded-full border px-3 py-1.5 text-[11px] transition-colors disabled:opacity-40 " + (compareOpen ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]")}
                                            >
                                                Compare A/B
                                            </button>
                                            {previousOptimizationSnapshot && weapon && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedCompareBuildBId(previousOptimizationSnapshot.id);
                                                            setCompareOpen(true);
                                                        }}
                                                        className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-[11px] text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-hover)]"
                                                    >
                                                        Compare vs Previous Build
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={handleUndoOptimization}
                                                        className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-[11px] text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)]"
                                                    >
                                                        Undo Optimization
                                                    </button>
                                                </>
                                            )}
                                            <div ref={shareMenuRef} className="relative">
                                                <button
                                                    type="button"
                                                    aria-haspopup="menu"
                                                    aria-expanded={showShareMenu}
                                                    onClick={() => setShowShareMenu((open) => !open)}
                                                    className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-[11px] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                                >
                                                    Share / Export {showShareMenu ? "▴" : "▾"}
                                                </button>
                                                {showShareMenu && (
                                                    <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2 shadow-[var(--wf-shadow-panel)]">
                                                        <button type="button" role="menuitem" onClick={() => void handleCopyShareLink()} disabled={!weapon} className="w-full rounded-lg px-3 py-2 text-left text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-40">
                                                            {shareFeedback === "Link copied" ? "Link copied" : "Copy Share Link"}
                                                        </button>
                                                        <button type="button" role="menuitem" onClick={() => setShowImportCode((open) => !open)} className="w-full rounded-lg px-3 py-2 text-left text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]">Import Code</button>
                                                        {showImportCode && (
                                                            <div className="mt-1 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2">
                                                                <input value={importCode} onChange={(event) => setImportCode(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void handleImportCode(); }} placeholder="Paste share link or code" className="w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2.5 py-2 text-xs text-[color:var(--wf-text)]" />
                                                                {shareFeedback && shareFeedback !== "Link copied" && <div className="mt-1.5 text-[11px] text-rose-400">{shareFeedback}</div>}
                                                                <button type="button" onClick={() => void handleImportCode()} className="mt-2 w-full rounded-lg border border-[color:var(--wf-accent-primary)] px-2.5 py-2 text-xs text-[color:var(--wf-accent-text)]">Load Build</button>
                                                            </div>
                                                        )}
                                                        <button type="button" role="menuitem" onClick={handleShareBuildImage} disabled={!currentBuildExport || sharingBuildImage} className="w-full rounded-lg px-3 py-2 text-left text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-40">
                                                            {sharingBuildImage ? "Generating Image…" : sharedBuildImage ? "Shared Build Image" : "Share Build Image"}
                                                        </button>
                                                        <div className="my-1 border-t border-[color:var(--wf-border-subtle)]" />
                                                        <div className="px-3 py-1 text-[10px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Advanced</div>
                                                        <button type="button" role="menuitem" onClick={handleCopyBuildExport} disabled={!currentBuildExport} className="w-full rounded-lg px-3 py-2 text-left text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-40">
                                                            {copiedExport ? "Copied Build JSON" : "Copy Build JSON"}
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                            <button
                                                onClick={() => weapon && resetBuildForWeapon(weapon)}
                                                disabled={!weapon}
                                                className="rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-[11px] text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] disabled:opacity-50"
                                            >
                                                Reset Build
                                            </button>
                                        </div>
                                    </div>
                                    {(optimizerProgress || optimizerNotice) && (
                                        <div className="mt-2 text-right text-[11px]" role={optimizerNotice ? "alert" : "status"}>
                                            {optimizerNotice
                                                ? <span className="text-amber-300">{optimizerNotice}</span>
                                                : <span className="text-[color:var(--wf-text-muted)]">{optimizerProgress}</span>}
                                        </div>
                                    )}
                                    {weapon && (
                                        <div className="mt-2 flex items-center justify-end gap-1 text-[10px] text-amber-300">
                                            <span>Set Mods</span>
                                            <InfoHint label="Set Mods model details">Vigilante, Gladiator, Sacrificial, Nira's Slam Damage, and supported Strain effects are modeled where triggered. Strain Infection uses the selected active-cyst count for Burst at impact on non-Exalted melee weapons; Strain Fever uses the same snapshot for Helminth Claws. Neither cyst timeline is modeled, and finite or sustained scoring excludes these assumptions. Sacrificial requires both selected melee mods; Nira applies only to melee Slam attacks and adds to Seismic Wave. Other shared set bonuses remain excluded from damage, TTK, and Auto Optimize. Enter distinct Vigilante, Gladiator, or Nira pieces equipped on your Warframe in Optimization options; supported individual stats on selected mods still apply.</InfoHint>
                                        </div>
                                    )}
                                    {showOptimizeOptions && (
                                        <div className="mt-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] p-3">
                                            <p className="mb-2 text-[11px] text-[color:var(--wf-text-muted)]">Capacity is enforced for every optimized build. Catalyst and Forma are included only when their options are enabled.</p>
                                            <ModBuilderConditionalPanel
                                                weapon={weapon}
                                                activeCalcWeapon={activeCalcWeapon}
                                                compatMods={compatMods}
                                                incarnonRecord={incarnonRecord}
                                                activeMetrics={activeMetrics}
                                                conditionalMode={conditionalMode}
                                                setConditionalMode={setConditionalMode}
                                                externalConditionalStacks={externalConditionalStacks}
                                                setExternalConditionalStacks={setExternalConditionalStacks}
                                                externalStatusTypeCount={externalStatusTypeCount}
                                                setExternalStatusTypeCount={setExternalStatusTypeCount}
                                                externalVigilanteSetModCount={externalVigilanteSetModCount}
                                                setExternalVigilanteSetModCount={setExternalVigilanteSetModCount}
                                                externalGladiatorSetModCount={externalGladiatorSetModCount}
                                                setExternalGladiatorSetModCount={setExternalGladiatorSetModCount}
                                                externalNiraSetModCount={externalNiraSetModCount}
                                                setExternalNiraSetModCount={setExternalNiraSetModCount}
                                                strainInfectionCystsAtImpact={strainInfectionCystsAtImpact}
                                                setStrainInfectionCystsAtImpact={setStrainInfectionCystsAtImpact}
                                                activeStaticDischargeSelected={activeStaticDischargeSelected}
                                                staticDischargeStartingOrder={staticDischargeStartingOrder}
                                                setStaticDischargeStartingOrder={setStaticDischargeStartingOrder}
                                                staticDischargeFirstAnimationSeconds={staticDischargeFirstAnimationSeconds}
                                                setStaticDischargeFirstAnimationSeconds={setStaticDischargeFirstAnimationSeconds}
                                                staticDischargeCycle={staticDischargeCycle}
                                                activeVileDischargeSelected={activeVileDischargeSelected}
                                                vileDischargeTimeline={vileDischargeTimeline}
                                                dreadfulKillshotCurrentHealth={dreadfulKillshotCurrentHealth}
                                                setDreadfulKillshotCurrentHealth={setDreadfulKillshotCurrentHealth}
                                                necrophagicVigorHealthDrained={necrophagicVigorHealthDrained}
                                                setNecrophagicVigorHealthDrained={setNecrophagicVigorHealthDrained}
                                                deadlyManeuversShotsRemaining={deadlyManeuversShotsRemaining}
                                                setDeadlyManeuversShotsRemaining={setDeadlyManeuversShotsRemaining}
                                                criticalPrecisionHeadshotProjectiles={criticalPrecisionHeadshotProjectiles}
                                                setCriticalPrecisionHeadshotProjectiles={setCriticalPrecisionHeadshotProjectiles}
                                                unseenDreadInvisibilityActive={unseenDreadInvisibilityActive}
                                                setUnseenDreadInvisibilityActive={setUnseenDreadInvisibilityActive}
                                                activeFluxOverdriveMaximumOscillatingStatusChancePercent={activeFluxOverdriveMaximumOscillatingStatusChancePercent}
                                                fluxOverdriveOscillatingStatusChancePercent={fluxOverdriveOscillatingStatusChancePercent}
                                                setFluxOverdriveOscillatingStatusChancePercent={setFluxOverdriveOscillatingStatusChancePercent}
                                                activeEnergyChannelBonusDamagePerEnergy={activeEnergyChannelBonusDamagePerEnergy}
                                                activeEnergyChannelMaximumBonusDamage={activeEnergyChannelMaximumBonusDamage}
                                                energyChannelEnergySpent={energyChannelEnergySpent}
                                                setEnergyChannelEnergySpent={setEnergyChannelEnergySpent}
                                                activeAvengingTruthDamageAbsorptionFraction={activeAvengingTruthDamageAbsorptionFraction}
                                                avengingTruthIncomingDamageBlocked={avengingTruthIncomingDamageBlocked}
                                                setAvengingTruthIncomingDamageBlocked={setAvengingTruthIncomingDamageBlocked}
                                                criticalMutationPriorKills={criticalMutationPriorKills}
                                                setCriticalMutationPriorKills={setCriticalMutationPriorKills}
                                                battacorAltFireChargeCount={battacorAltFireChargeCount}
                                                setBattacorAltFireChargeCount={setBattacorAltFireChargeCount}
                                                activeSentientBarrageSelected={activeSentientBarrageSelected}
                                                sentientBarrageNextDischargeReady={sentientBarrageNextDischargeReady}
                                                setSentientBarrageNextDischargeReady={setSentientBarrageNextDischargeReady}
                                                sentientSurgeRefillPerKill={sentientSurgeRefillPerKill}
                                                sentientSurgeActiveTendrils={sentientSurgeActiveTendrils}
                                                hasActiveProtonJet={hasActiveProtonJet}
                                                hasActiveProtonSnap={hasActiveProtonSnap}
                                                activeProtonSnapConditional={activeProtonSnapConditional}
                                                externalStatusTypesOpen={externalStatusTypesOpen}
                                                setExternalStatusTypesOpen={setExternalStatusTypesOpen}
                                                externalStatusTypes={externalStatusTypes}
                                                setExternalStatusTypes={setExternalStatusTypes}
                                                targetStartsWithHeat={targetStartsWithHeat}
                                                setTargetStartsWithHeat={setTargetStartsWithHeat}
                                                externalHeatElementalDamageBonusPercentInput={externalHeatElementalDamageBonusPercentInput}
                                                setExternalHeatElementalDamageBonusPercentInput={setExternalHeatElementalDamageBonusPercentInput}
                                                externalHeatFactionDamageBonusPercentInput={externalHeatFactionDamageBonusPercentInput}
                                                setExternalHeatFactionDamageBonusPercentInput={setExternalHeatFactionDamageBonusPercentInput}
                                                targetDistanceMeters={targetDistanceMeters}
                                                setTargetDistanceMeters={setTargetDistanceMeters}
                                                falloffRelevantAttacks={falloffRelevantAttacks}
                                                selectedFalloffAttack={selectedFalloffAttack}
                                                attackFalloffDistanceMeters={attackFalloffDistanceMeters}
                                                setAttackFalloffDistanceMeters={setAttackFalloffDistanceMeters}
                                                targetRadiusMeters={targetRadiusMeters}
                                                setTargetRadiusMeters={setTargetRadiusMeters}
                                                activeOverpressuredRoundsSelected={activeOverpressuredRoundsSelected}
                                                overpressuredRoundsSpreadMinimumDegrees={overpressuredRoundsSpreadMinimumDegrees}
                                                setOverpressuredRoundsSpreadMinimumDegrees={setOverpressuredRoundsSpreadMinimumDegrees}
                                                overpressuredRoundsSpreadMaximumDegrees={overpressuredRoundsSpreadMaximumDegrees}
                                                setOverpressuredRoundsSpreadMaximumDegrees={setOverpressuredRoundsSpreadMaximumDegrees}
                                                mausolonRangeNote={mausolonRangeNote}
                                                selectedAttackOutOfRange={selectedAttackOutOfRange}
                                                supportsKineticKiller={supportsKineticKiller}
                                                playerSlidingAtImpact={playerSlidingAtImpact}
                                                setPlayerSlidingAtImpact={setPlayerSlidingAtImpact}
                                                maxMeleeComboMultiplier={maxMeleeComboMultiplier}
                                                meleeComboMultiplier={meleeComboMultiplier}
                                                setMeleeComboMultiplier={setMeleeComboMultiplier}
                                                activeBuildHasTennokai={activeBuildHasTennokai}
                                                tennokaiRegularHitsBetweenHeavy={tennokaiRegularHitsBetweenHeavy}
                                                setTennokaiRegularHitsBetweenHeavy={setTennokaiRegularHitsBetweenHeavy}
                                                tennokaiBlockedHitsBetweenHeavy={tennokaiBlockedHitsBetweenHeavy}
                                                setTennokaiBlockedHitsBetweenHeavy={setTennokaiBlockedHitsBetweenHeavy}
                                            />
                                            <ModBuilderWeaponConfigPanel
                                                weapon={weapon}
                                                buildCfg={buildCfg}
                                                setBuildCfg={setBuildCfg}
                                                allowNonMax={allowNonMax}
                                                setAllowNonMax={setAllowNonMax}
                                                onlyOwned={onlyOwned}
                                                setOnlyOwned={setOnlyOwned}
                                                factionOn={factionOn}
                                                onToggleFactionFocus={(active: boolean) => {
                                                    setFactionOn(active);
                                                    if (!active) {
                                                        setUseCustomTargetStats(false);
                                                        setSelectedEnemyProfileId("");
                                                        setIsEximus(false);
                                                        setBossBlastStackCap(false);
                                                        setIsSteelPath(false);
                                                        setNearbyEnemyCount(0);
                                                        setNearbyGasOuterEnemyCount(0);
                                                        setNearbyBlastEnemyCount(0);
                                                    }
                                                }}
                                                allowCatalyst={allowCatalyst}
                                                setAllowCatalyst={setAllowCatalyst}
                                                allowForma={allowForma}
                                                setAllowForma={setAllowForma}
                                                maxFormaAllowed={maxFormaAllowed}
                                                setMaxFormaAllowed={setMaxFormaAllowed}
                                                maxOptimizerForma={maxOptimizerForma}
                                                optExilus={optExilus}
                                                setOptExilus={setOptExilus}
                                                optArcane={optArcane}
                                                setOptArcane={setOptArcane}
                                                incarnonRecord={incarnonRecord}
                                                selectedIncarnonTierCount={selectedIncarnonTierCount}
                                                setIncarnonPickerTier={setIncarnonPickerTier}
                                            >
                                                <ModBuilderTargetPanel
                                                    weapon={weapon}
                                                    activeCalcWeapon={activeCalcWeapon}
                                                    factionOn={factionOn}
                                                    faction={faction}
                                                    setFaction={setFaction}
                                                    selectedEnemyProfileId={selectedEnemyProfileId}
                                                    setSelectedEnemyProfileId={setSelectedEnemyProfileId}
                                                    selectedEnemyProfile={selectedEnemyProfile}
                                                    selectEnemyProfile={selectEnemyProfile}
                                                    headshotRatePercent={headshotRatePercent}
                                                    setHeadshotRatePercent={setHeadshotRatePercent}
                                                    useCustomTargetStats={useCustomTargetStats}
                                                    setUseCustomTargetStats={setUseCustomTargetStats}
                                                    nearbySwipeTargetCount={nearbySwipeTargetCount}
                                                    setNearbySwipeTargetCount={setNearbySwipeTargetCount}
                                                    nearbyVulcanBlitzEnemyCount={nearbyVulcanBlitzEnemyCount}
                                                    setNearbyVulcanBlitzEnemyCount={setNearbyVulcanBlitzEnemyCount}
                                                    nearbyVulcanBlitzAverageDistanceMeters={nearbyVulcanBlitzAverageDistanceMeters}
                                                    setNearbyVulcanBlitzAverageDistanceMeters={setNearbyVulcanBlitzAverageDistanceMeters}
                                                    nearbyAcidShellsEnemyCount={nearbyAcidShellsEnemyCount}
                                                    setNearbyAcidShellsEnemyCount={setNearbyAcidShellsEnemyCount}
                                                    nearbyAcidShellsAverageDistanceMeters={nearbyAcidShellsAverageDistanceMeters}
                                                    setNearbyAcidShellsAverageDistanceMeters={setNearbyAcidShellsAverageDistanceMeters}
                                                    nearbyThermomagneticShellsEnemyCount={nearbyThermomagneticShellsEnemyCount}
                                                    setNearbyThermomagneticShellsEnemyCount={setNearbyThermomagneticShellsEnemyCount}
                                                    nearbyThermomagneticShellsAverageDistanceMeters={nearbyThermomagneticShellsAverageDistanceMeters}
                                                    setNearbyThermomagneticShellsAverageDistanceMeters={setNearbyThermomagneticShellsAverageDistanceMeters}
                                                    nearbyCombustionBeamEnemyCount={nearbyCombustionBeamEnemyCount}
                                                    setNearbyCombustionBeamEnemyCount={setNearbyCombustionBeamEnemyCount}
                                                    nearbyCombustionBeamAverageDistanceMeters={nearbyCombustionBeamAverageDistanceMeters}
                                                    setNearbyCombustionBeamAverageDistanceMeters={setNearbyCombustionBeamAverageDistanceMeters}
                                                    nearbyEnemyCount={nearbyEnemyCount}
                                                    setNearbyEnemyCount={setNearbyEnemyCount}
                                                    nearbyGasOuterEnemyCount={nearbyGasOuterEnemyCount}
                                                    setNearbyGasOuterEnemyCount={setNearbyGasOuterEnemyCount}
                                                    nearbyBlastEnemyCount={nearbyBlastEnemyCount}
                                                    setNearbyBlastEnemyCount={setNearbyBlastEnemyCount}
                                                    bossBlastStackCap={bossBlastStackCap}
                                                    setBossBlastStackCap={setBossBlastStackCap}
                                                    punctureVipStackCap={punctureVipStackCap}
                                                    setPunctureVipStackCap={setPunctureVipStackCap}
                                                    isEximus={isEximus}
                                                    setIsEximus={setIsEximus}
                                                    isSteelPath={isSteelPath}
                                                    setIsSteelPath={setIsSteelPath}
                                                    scaleCustomTargetByLevel={scaleCustomTargetByLevel}
                                                    setScaleCustomTargetByLevel={setScaleCustomTargetByLevel}
                                                    enemyScalingFaction={enemyScalingFaction}
                                                    setEnemyScalingFaction={setEnemyScalingFaction}
                                                    enemyBaseLevel={enemyBaseLevel}
                                                    setEnemyBaseLevel={setEnemyBaseLevel}
                                                    enemyCurrentLevel={enemyCurrentLevel}
                                                    setEnemyCurrentLevel={setEnemyCurrentLevel}
                                                    customTargetStats={customTargetStats}
                                                    setCustomTargetStats={setCustomTargetStats}
                                                    resolvedCustomTargetStats={resolvedCustomTargetStats}
                                                    customToxinBypassesShields={customToxinBypassesShields}
                                                    setCustomToxinBypassesShields={setCustomToxinBypassesShields}
                                                    enemyShieldGateHitMode={enemyShieldGateHitMode}
                                                    setEnemyShieldGateHitMode={setEnemyShieldGateHitMode}
                                                    targetStatusImmunities={targetStatusImmunities}
                                                    setTargetStatusImmunities={setTargetStatusImmunities}
                                                />
                                            </ModBuilderWeaponConfigPanel>
                                        </div>
                                    )}
                                </div>

                                {compareOpen && weapon && compareContext && (
                                    <div className="border-b border-[color:var(--wf-border-subtle)] p-4">
                                        <ModBuilderComparePanel
                                            context={compareContext}
                                            buildA={captureActiveSnapshot("Current Active Build", "active")}
                                            candidatesB={compareCandidatesB}
                                            selectedBuildBId={selectedCompareBuildBId}
                                            onSelectBuildB={setSelectedCompareBuildBId}
                                            onApplyBuildB={(snapshot) => {
                                                applyBuildSnapshot(snapshot);
                                                setCompareOpen(false);
                                            }}
                                            onSwapBuilds={swapCompareSnapshot}
                                            onClose={() => setCompareOpen(false)}
                                        />
                                    </div>
                                )}

                                {weapon ? (
                                <div className="grid min-w-0 gap-4 p-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)] lg:items-start">
                                    <div className="min-w-0 lg:order-2 lg:sticky lg:top-3 lg:max-h-[calc(100dvh-110px)] lg:overflow-y-auto">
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
                                    </div>
                                    <div className="min-w-0 lg:order-1">
                                    <ModBuilderSlotsSection
                                        weapon={weapon}
                                        activeCalcWeapon={activeCalcWeapon}
                                        targetHeadIsWeakPoint={targetHeadIsWeakPoint}
                                        factionOn={factionOn}
                                        faction={faction}
                                        activeTargetAssumptions={activeTargetAssumptions}
                                        targetProfileOverride={targetProfileOverride}
                                        deadlyManeuversShotsRemaining={deadlyManeuversShotsRemaining}
                                        criticalPrecisionHeadshotProjectiles={criticalPrecisionHeadshotProjectiles}
                                        unseenDreadInvisibilityActive={unseenDreadInvisibilityActive}
                                        criticalMutationPriorKills={criticalMutationPriorKills}
                                        necrophagicVigorHealthDrained={necrophagicVigorHealthDrained}
                                        battacorAltFireChargeCount={battacorAltFireChargeCount}
                                        sentientBarrageNextDischargeReady={sentientBarrageNextDischargeReady}
                                        strainInfectionCystsAtImpact={strainInfectionCystsAtImpact}
                                        tennokaiBlockedHitsBetweenHeavy={tennokaiBlockedHitsBetweenHeavy}
                                        goal={goal}
                                        slots={slots}
                                        ranks={ranks}
                                        slotPols={slotPols}
                                        compatMods={compatMods}
                                        usedGroups={usedGroups}
                                        ownedSet={ownedSet}
                                        excluded={excluded}
                                        handleSlotChange={handleSlotChange}
                                        handleRankChange={handleRankChange}
                                        handlePolChange={handlePolChange}
                                        stanceMod={stanceMod}
                                        stanceRank={stanceRank}
                                        stancePol={stancePol}
                                        stanceMods={stanceMods}
                                        fixedStanceMod={fixedStanceMod}
                                        setStanceMod={setStanceMod}
                                        setStanceRank={setStanceRank}
                                        setStancePol={setStancePol}
                                        hasExilus={hasExilus}
                                        setHasExilus={setHasExilus}
                                        exilusMod={exilusMod}
                                        exilusRank={exilusRank}
                                        exilusPol={exilusPol}
                                        setExilusMod={setExilusMod}
                                        setExilusRank={setExilusRank}
                                        setExilusPol={setExilusPol}
                                        handleExilusChange={handleExilusChange}
                                        toggleExclude={toggleExclude}
                                        draggedSlot={draggedSlot}
                                        dragOverSlot={dragOverSlot}
                                        setDraggedSlot={setDraggedSlot}
                                        setDragOverSlot={setDragOverSlot}
                                        canSwapSlots={canSwapSlots}
                                        handleDropSwap={handleDropSwap}
                                        arcane1={arcane1}
                                        arcane1Rank={arcane1Rank}
                                        setArcane1={setArcane1}
                                        setArcane1Rank={setArcane1Rank}
                                        includeArcaneStats={includeArcaneStats}
                                        setIncludeArcaneStats={setIncludeArcaneStats}
                                        weaponArcanes={weaponArcanes}
                                        optArcane={optArcane}
                                        warframeArmorInput={warframeArmorInput}
                                        setWarframeArmorInput={setWarframeArmorInput}
                                        warframeArmor={warframeArmor}
                                        warframeEnergyArcanePanel={warframeEnergyArcanePanel}
                                    />
                                    </div>
                                </div>
                                ) : (
                                    <div className="p-6 text-center text-[color:var(--wf-text-dim)] text-sm">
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


