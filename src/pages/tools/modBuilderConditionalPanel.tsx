import type { Dispatch, SetStateAction } from "react";
import type { IncarnonWeaponRecord } from "../../domain/catalog/incarnonCatalog";
import { SPRING_LOADED_BROADHEAD_PATH, type ConditionalEffect, type ModEntry } from "../../domain/catalog/modCatalog";
import { clampMeleeComboMultiplier, usesMeleeDamageModel, type WeaponAttack, type WeaponEntry } from "../../domain/catalog/weaponCatalog";
import {
    calculateBuild,
    normalizeAvengingTruthIncomingDamageBlocked,
    normalizeBattacorAltFireChargeCount,
    normalizeCriticalMutationPriorKills,
    normalizeCriticalPrecisionHeadshotProjectiles,
    normalizeDeadlyManeuversShotsRemaining,
    normalizeDreadfulKillshotCurrentHealth,
    normalizeEnergyChannelEnergySpent,
    normalizeFluxOverdriveOscillatingStatusChancePercent,
    normalizeNecrophagicVigorHealthDrained,
    normalizeStrainInfectionCystCount,
    type ConditionalState,
} from "../../domain/logic/damageCalc";
import { normalizeStaticDischargeFirstAnimationSeconds, type StaticDischargeCycleResult, type StaticDischargeStartingOrder } from "../../domain/logic/staticDischargeCycle";
import { EXTERNAL_STATUS_TYPE_OPTIONS, normalizeExternalStatusTypes, type ExternalStatusType } from "../../domain/logic/uniqueStatusRules";
import type { VileDischargeTimelineResult } from "../../domain/logic/vileDischargeTimeline";
import { fmt, parseExternalHeatBonusPercentInput } from "./modBuilderExport";
import { InfoHint } from "../../ui/components/InfoHint";

export interface ModBuilderConditionalPanelProps {
    weapon: WeaponEntry | null;
    activeCalcWeapon: WeaponEntry | null;
    compatMods: ModEntry[];
    incarnonRecord: IncarnonWeaponRecord | null | undefined;
    activeMetrics: ReturnType<typeof calculateBuild> | null;
    conditionalMode: ConditionalState["mode"];
    setConditionalMode: (value: ConditionalState["mode"]) => void;
    externalConditionalStacks: number;
    setExternalConditionalStacks: (value: number) => void;
    externalStatusTypeCount: number;
    setExternalStatusTypeCount: (value: number) => void;
    externalVigilanteSetModCount: number;
    setExternalVigilanteSetModCount: (value: number) => void;
    externalGladiatorSetModCount: number;
    setExternalGladiatorSetModCount: (value: number) => void;
    externalNiraSetModCount: number;
    setExternalNiraSetModCount: (value: number) => void;
    strainInfectionCystsAtImpact: number;
    setStrainInfectionCystsAtImpact: (value: number) => void;
    activeStaticDischargeSelected: boolean;
    staticDischargeStartingOrder: StaticDischargeStartingOrder;
    setStaticDischargeStartingOrder: (value: StaticDischargeStartingOrder) => void;
    staticDischargeFirstAnimationSeconds: number;
    setStaticDischargeFirstAnimationSeconds: (value: number) => void;
    staticDischargeCycle: StaticDischargeCycleResult | null;
    activeVileDischargeSelected: boolean;
    vileDischargeTimeline: VileDischargeTimelineResult | null;
    dreadfulKillshotCurrentHealth: number;
    setDreadfulKillshotCurrentHealth: (value: number) => void;
    necrophagicVigorHealthDrained: number;
    setNecrophagicVigorHealthDrained: (value: number) => void;
    deadlyManeuversShotsRemaining: number;
    setDeadlyManeuversShotsRemaining: (value: number) => void;
    criticalPrecisionHeadshotProjectiles: number;
    setCriticalPrecisionHeadshotProjectiles: (value: number) => void;
    unseenDreadInvisibilityActive: boolean;
    setUnseenDreadInvisibilityActive: (value: boolean) => void;
    activeFluxOverdriveMaximumOscillatingStatusChancePercent: number;
    fluxOverdriveOscillatingStatusChancePercent: number;
    setFluxOverdriveOscillatingStatusChancePercent: (value: number) => void;
    activeEnergyChannelBonusDamagePerEnergy: number;
    activeEnergyChannelMaximumBonusDamage: number;
    energyChannelEnergySpent: number;
    setEnergyChannelEnergySpent: (value: number) => void;
    activeAvengingTruthDamageAbsorptionFraction: number;
    avengingTruthIncomingDamageBlocked: number;
    setAvengingTruthIncomingDamageBlocked: (value: number) => void;
    criticalMutationPriorKills: number;
    setCriticalMutationPriorKills: (value: number) => void;
    battacorAltFireChargeCount: number;
    setBattacorAltFireChargeCount: (value: number) => void;
    activeSentientBarrageSelected: boolean;
    sentientBarrageNextDischargeReady: boolean;
    setSentientBarrageNextDischargeReady: (value: boolean) => void;
    sentientSurgeRefillPerKill: number;
    sentientSurgeActiveTendrils: number;
    hasActiveProtonJet: boolean;
    hasActiveProtonSnap: boolean;
    activeProtonSnapConditional: ConditionalEffect | undefined;
    externalStatusTypesOpen: boolean;
    setExternalStatusTypesOpen: Dispatch<SetStateAction<boolean>>;
    externalStatusTypes: ExternalStatusType[];
    setExternalStatusTypes: Dispatch<SetStateAction<ExternalStatusType[]>>;
    targetStartsWithHeat: boolean;
    setTargetStartsWithHeat: (value: boolean) => void;
    externalHeatElementalDamageBonusPercentInput: string;
    setExternalHeatElementalDamageBonusPercentInput: (value: string) => void;
    externalHeatFactionDamageBonusPercentInput: string;
    setExternalHeatFactionDamageBonusPercentInput: (value: string) => void;
    targetDistanceMeters: number | undefined;
    setTargetDistanceMeters: (value: number | undefined) => void;
    falloffRelevantAttacks: (WeaponAttack | undefined)[];
    selectedFalloffAttack: WeaponAttack | undefined;
    attackFalloffDistanceMeters: number | undefined;
    setAttackFalloffDistanceMeters: (value: number | undefined) => void;
    targetRadiusMeters: number | undefined;
    setTargetRadiusMeters: (value: number | undefined) => void;
    activeOverpressuredRoundsSelected: boolean;
    overpressuredRoundsSpreadMinimumDegrees: number | undefined;
    setOverpressuredRoundsSpreadMinimumDegrees: (value: number | undefined) => void;
    overpressuredRoundsSpreadMaximumDegrees: number | undefined;
    setOverpressuredRoundsSpreadMaximumDegrees: (value: number | undefined) => void;
    mausolonRangeNote: string | undefined;
    selectedAttackOutOfRange: boolean;
    supportsKineticKiller: boolean;
    playerSlidingAtImpact: boolean;
    setPlayerSlidingAtImpact: (value: boolean) => void;
    maxMeleeComboMultiplier: number;
    meleeComboMultiplier: number;
    setMeleeComboMultiplier: (value: number) => void;
    activeBuildHasTennokai: boolean;
    tennokaiRegularHitsBetweenHeavy: number;
    setTennokaiRegularHitsBetweenHeavy: (value: number) => void;
    tennokaiBlockedHitsBetweenHeavy: number;
    setTennokaiBlockedHitsBetweenHeavy: (value: number) => void;
}

export function ModBuilderConditionalPanel({
    weapon,
    activeCalcWeapon,
    compatMods,
    incarnonRecord,
    activeMetrics,
    conditionalMode,
    setConditionalMode,
    externalConditionalStacks,
    setExternalConditionalStacks,
    externalStatusTypeCount,
    setExternalStatusTypeCount,
    externalVigilanteSetModCount,
    setExternalVigilanteSetModCount,
    externalGladiatorSetModCount,
    setExternalGladiatorSetModCount,
    externalNiraSetModCount,
    setExternalNiraSetModCount,
    strainInfectionCystsAtImpact,
    setStrainInfectionCystsAtImpact,
    activeStaticDischargeSelected,
    staticDischargeStartingOrder,
    setStaticDischargeStartingOrder,
    staticDischargeFirstAnimationSeconds,
    setStaticDischargeFirstAnimationSeconds,
    staticDischargeCycle,
    activeVileDischargeSelected,
    vileDischargeTimeline,
    dreadfulKillshotCurrentHealth,
    setDreadfulKillshotCurrentHealth,
    necrophagicVigorHealthDrained,
    setNecrophagicVigorHealthDrained,
    deadlyManeuversShotsRemaining,
    setDeadlyManeuversShotsRemaining,
    criticalPrecisionHeadshotProjectiles,
    setCriticalPrecisionHeadshotProjectiles,
    unseenDreadInvisibilityActive,
    setUnseenDreadInvisibilityActive,
    activeFluxOverdriveMaximumOscillatingStatusChancePercent,
    fluxOverdriveOscillatingStatusChancePercent,
    setFluxOverdriveOscillatingStatusChancePercent,
    activeEnergyChannelBonusDamagePerEnergy,
    activeEnergyChannelMaximumBonusDamage,
    energyChannelEnergySpent,
    setEnergyChannelEnergySpent,
    activeAvengingTruthDamageAbsorptionFraction,
    avengingTruthIncomingDamageBlocked,
    setAvengingTruthIncomingDamageBlocked,
    criticalMutationPriorKills,
    setCriticalMutationPriorKills,
    battacorAltFireChargeCount,
    setBattacorAltFireChargeCount,
    activeSentientBarrageSelected,
    sentientBarrageNextDischargeReady,
    setSentientBarrageNextDischargeReady,
    sentientSurgeRefillPerKill,
    sentientSurgeActiveTendrils,
    hasActiveProtonJet,
    hasActiveProtonSnap,
    activeProtonSnapConditional,
    externalStatusTypesOpen,
    setExternalStatusTypesOpen,
    externalStatusTypes,
    setExternalStatusTypes,
    targetStartsWithHeat,
    setTargetStartsWithHeat,
    externalHeatElementalDamageBonusPercentInput,
    setExternalHeatElementalDamageBonusPercentInput,
    externalHeatFactionDamageBonusPercentInput,
    setExternalHeatFactionDamageBonusPercentInput,
    targetDistanceMeters,
    setTargetDistanceMeters,
    falloffRelevantAttacks,
    selectedFalloffAttack,
    attackFalloffDistanceMeters,
    setAttackFalloffDistanceMeters,
    targetRadiusMeters,
    setTargetRadiusMeters,
    activeOverpressuredRoundsSelected,
    overpressuredRoundsSpreadMinimumDegrees,
    setOverpressuredRoundsSpreadMinimumDegrees,
    overpressuredRoundsSpreadMaximumDegrees,
    setOverpressuredRoundsSpreadMaximumDegrees,
    mausolonRangeNote,
    selectedAttackOutOfRange,
    supportsKineticKiller,
    playerSlidingAtImpact,
    setPlayerSlidingAtImpact,
    maxMeleeComboMultiplier,
    meleeComboMultiplier,
    setMeleeComboMultiplier,
    activeBuildHasTennokai,
    tennokaiRegularHitsBetweenHeavy,
    setTennokaiRegularHitsBetweenHeavy,
    tennokaiBlockedHitsBetweenHeavy,
    setTennokaiBlockedHitsBetweenHeavy,
}: ModBuilderConditionalPanelProps) {
    return (
        <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
                <label htmlFor="conditional-state" className="text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-muted)]">Conditional effects</label>
                <select
                    id="conditional-state"
                    value={conditionalMode}
                    onChange={(event) => setConditionalMode(event.target.value as ConditionalState["mode"])}
                    className="rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                >
                    <option value="initial">Initial state</option>
                    <option value="realistic">Realistic ramp-up estimate</option>
                    <option value="fullyStacked">Fully stacked scenario</option>
                    <option value="custom">External stacks</option>
                </select>
                {weapon?.category === "Primary" && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
                            <span>Additional distinct Vigilante pieces on other gear</span>
                            <input
                                aria-label="Additional distinct Vigilante set mods on other gear"
                                type="number"
                                min={0}
                                max={6}
                                step={1}
                                value={externalVigilanteSetModCount}
                                onChange={(event) => setExternalVigilanteSetModCount(Math.max(0, Math.min(6, Math.floor(Number(event.target.value) || 0))))}
                                className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">+5% crit upgrade chance per piece <InfoHint label="Vigilante set bonus details">Each distinct set piece adds a 5% chance for a landed Primary critical hit to gain one tier, up to 30%. Count pieces equipped on other gear; do not count a duplicate mod identity of one selected in this build. Sources: <a href="https://wiki.warframe.com/w/Set_Mod" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">WARFRAME Wiki: Set Mods</a>, <a href="https://wiki.warframe.com/w/Critical_Multiplier" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Critical Multiplier</a>.</InfoHint></p>
                    </div>
                )}
                {weapon?.category === "Melee" && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
                            <span>Additional distinct Gladiator pieces on your Warframe</span>
                            <input
                                aria-label="Additional Gladiator set mods on your Warframe"
                                type="number"
                                min={0}
                                max={3}
                                step={1}
                                value={externalGladiatorSetModCount}
                                onChange={(event) => setExternalGladiatorSetModCount(Math.max(0, Math.min(3, Math.floor(Number(event.target.value) || 0))))}
                                className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">+10% crit chance per combo tier <InfoHint label="Gladiator set bonus details">Each distinct Gladiator piece adds 10% relative melee Critical Chance per combo tier above 1x (110% per piece at 12x). Selected melee mods are counted automatically; count distinct Gladiator mods equipped on your Warframe, up to three. Sources: <a href="https://wiki.warframe.com/w/Set_Mod" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">WARFRAME Wiki: Set Mods</a>, <a href="https://wiki.warframe.com/w/Critical_Chance" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Critical Chance</a>.</InfoHint></p>
                    </div>
                )}
                {((activeCalcWeapon?.category === "Melee" && !activeCalcWeapon.isExalted) ||
                    (activeCalcWeapon?.category === "Companion" && activeCalcWeapon.tags.includes("HELMINTH_WEAPON"))) && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
                            <span>Active Strain cysts at impact</span>
                            <input
                                aria-label="Active Strain cysts at impact"
                                type="number"
                                min={0}
                                max={8}
                                step={1}
                                value={strainInfectionCystsAtImpact}
                                onChange={(event) => setStrainInfectionCystsAtImpact(normalizeStrainInfectionCystCount(Number(event.target.value)))}
                                className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">Static Burst snapshot ({strainInfectionCystsAtImpact} cysts) <InfoHint label="Strain cyst bonus details">Assumes {strainInfectionCystsAtImpact} active Strain cysts at impact. Strain Infection adds its listed Critical Damage per cyst to non-Exalted melee Burst scoring; Strain Fever adds its listed Damage per cyst to Helminth Claws Burst scoring. The selected count stays static within the calculation. Cyst growth, eruption timing, and average uptime are not modeled; Scaling, sustained and stance-average DPS, direct finite TTK, Expected TTK, and 5s Avg DPS ignore this assumption. The planner follows Strain Fever's rank values and Update 37 correction; the Wiki's +240% note conflicts with the eight-cyst result. Sources: <a href="https://wiki.warframe.com/w/Strain_Infection" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Strain Infection</a>, <a href="https://wiki.warframe.com/w/Strain_Fever" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Strain Fever</a>.</InfoHint></p>
                    </div>
                )}
                {(weapon?.name === "Prova" || weapon?.name === "Prova Vandal") && activeStaticDischargeSelected && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <div className="grid gap-2 sm:grid-cols-2">
                            <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
                                <span>Static Discharge starting order</span>
                                <select
                                    aria-label="Static Discharge starting order"
                                    value={staticDischargeStartingOrder}
                                    onChange={(event) => setStaticDischargeStartingOrder(event.target.value as StaticDischargeStartingOrder)}
                                    className="rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none"
                                >
                                    <option value="spinThenOverhead">Spin → Overhead</option>
                                    <option value="overheadThenSpin">Overhead → Spin</option>
                                </select>
                            </label>
                            <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                    className="w-20 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none"
                                />
                            </label>
                        </div>
                        {staticDischargeCycle?.supported ? (
                            <p className="mt-2 text-[10px] leading-relaxed text-[color:var(--wf-text)]">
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
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        {vileDischargeTimeline?.supported ? (
                            <p className="text-[10px] leading-relaxed text-[color:var(--wf-text)]">
                                Four-cycle estimate: <strong>{fmt(vileDischargeTimeline.averageDamagePerSecond, 1)} applied damage/s</strong> over {fmt(vileDischargeTimeline.elapsedSeconds, 2)}s, with {fmt(vileDischargeTimeline.primaryAttacks, 0)} primary attacks, {fmt(vileDischargeTimeline.dotTicks, 0)} DoT ticks, and {vileDischargeTimeline.targetKills} repeated target defeats. Charge per release: {vileDischargeTimeline.chargePerDischarge.map((charge) => fmt(charge, 0)).join(" / ")}. Direct primary hits and timed DoTs charge the selected rank cap; each release adds a modded 10 Impact contact hit and a separate Toxin explosion{vileDischargeTimeline.nearbyExplosionDamage > 0 ? `, including ${fmt(vileDischargeTimeline.nearbyExplosionDamage, 1)} aggregate damage and ${vileDischargeTimeline.nearbyTargetKills} defeats across configured neighbors` : ""}.
                            </p>
                        ) : (
                            <p className="text-[10px] leading-relaxed text-amber-300">
                                {vileDischargeTimeline?.limitation ?? "Select Embolist Normal Attack and equip Vile Discharge to calculate the cycle."}
                            </p>
                        )}
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            This event estimate assumes release when charge reaches the cap, centers the explosion on the selected target, uses deterministic expected status counts, and caps raw overkill before defenses. It includes reload and the 0.4s base Alt-Fire action lock. Set same-profile neighbor counts in the custom target controls: targets in 0–3m and the 3–6m annulus receive area-uniform average falloff estimates, linearly interpolated from full center damage to 20% at 6m because the Wiki gives only approximate 80% edge falloff. Neighbor kills reset to the entered profile; their damage does not charge Vile Discharge. Exact target positions, falloff curve, stochastic proc histories, changing conditional stacks, and dynamic armor/status defenses are not modeled; this is not finite TTK or 5s DPS.
                        </p>
                        <a href="https://wiki.warframe.com/w/Vile_Discharge" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Vile Discharge</a>
                    </div>
                )}
                {activeCalcWeapon?.name === "Basmu" && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
                            <span>Dreadful Killshot current Warframe Health</span>
                            <input
                                aria-label="Dreadful Killshot current Warframe Health"
                                type="number"
                                min={0}
                                step={1}
                                value={dreadfulKillshotCurrentHealth}
                                onChange={(event) => setDreadfulKillshotCurrentHealth(normalizeDreadfulKillshotCurrentHealth(Number(event.target.value)))}
                                className="w-20 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            Dreadful Killshot uses current Warframe Health, including bonuses. The selected rank adds its listed Damage and Status Chance per 75 Health, rounded down to 20% increments and capped at 360%. This is a static snapshot used only by Burst scoring and Burst Auto Optimize. Health buffs and damage taken are not simulated; Scaling, sustained/stance DPS, finite TTK, Expected TTK, and 5s Avg DPS ignore this input.
                        </p>
                        <a href="https://wiki.warframe.com/w/Dreadful_Killshot" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Dreadful Killshot</a>
                    </div>
                )}
                {(activeCalcWeapon?.name === "Hema" || activeCalcWeapon?.name === "Coda Hema") &&
                    activeCalcWeapon.selectedAttackIsAreaDamage !== true && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                className="w-20 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            Enter the Health actually drained by the assumed prior reload (up to 720). Necrophagic Vigor adds its rank value per 20 Health to Critical Chance and Critical Damage, capped at +360% each. This snapshot applies only to direct Burst scoring and Burst Auto Optimize; magazine refill, reload timing, later Health changes, Scaling, finite TTK, sustained DPS, and 5s DPS are not modeled. It assumes solo/host play; the Wiki reports a client-side bug where the buff may not apply when you are not host.
                        </p>
                        <a href="https://wiki.warframe.com/w/Necrophagic_Vigor" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Necrophagic Vigor</a>
                    </div>
                )}
                {(activeCalcWeapon?.name === "Magnus" || activeCalcWeapon?.name === "Magnus Prime") &&
                    activeCalcWeapon.selectedAttackIsAreaDamage !== true && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
                            <span>Deadly Maneuvers buffed shots remaining after dodge</span>
                            <input
                                aria-label="Deadly Maneuvers buffed shots remaining after dodge"
                                type="number"
                                min={0}
                                max={2}
                                step={1}
                                value={deadlyManeuversShotsRemaining}
                                onChange={(event) => setDeadlyManeuversShotsRemaining(normalizeDeadlyManeuversShotsRemaining(Number(event.target.value)))}
                                className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            Enter 0–2 remaining shots after a dodge. With the augment equipped, its rank-listed +100% to +400% Critical Chance applies multiplicatively after other bonuses on headshots; Burst averages the next two shots using the configured headshot share. Dodge timing and shot history are not simulated. Scaling, sustained DPS, finite TTK, Expected TTK, and 5s Avg DPS ignore this snapshot.
                        </p>
                        <a href="https://wiki.warframe.com/w/Deadly_Maneuvers" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Deadly Maneuvers</a>
                    </div>
                )}
                {activeCalcWeapon && ((activeCalcWeapon.name === "Tiberon" && activeCalcWeapon.trigger === "Burst") ||
                    (activeCalcWeapon.name === "Tiberon Prime" && activeCalcWeapon.selectedAttackName === "Burst")) &&
                    activeCalcWeapon.trigger === "Burst" && activeCalcWeapon.selectedAttackIsAreaDamage === false && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            Enter 0–200 headshot projectiles recorded before this Burst. With Critical Precision equipped, each adds the selected rank's bonus to base Critical Chance, additively with similar mods and capped at +500%. Missed-burst decay and shot history are not simulated. Only Burst and Burst Auto Optimize use this snapshot; finite TTK and 5s DPS exclude it.
                        </p>
                        <a href="https://wiki.warframe.com/w/Critical_Precision" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Critical Precision</a>
                    </div>
                )}
                {activeCalcWeapon?.name === "Dread" && activeCalcWeapon.selectedAttackIsAreaDamage === false && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
                            <span>Assume Dread is invisible</span>
                            <input
                                aria-label="Assume Dread is invisible for Unseen Dread"
                                type="checkbox"
                                checked={unseenDreadInvisibilityActive}
                                onChange={(event) => setUnseenDreadInvisibilityActive(event.target.checked)}
                                className="h-4 w-4 rounded border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] text-sky-500 focus:ring-sky-500"
                            />
                        </label>
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            With Unseen Dread equipped, the selected rank adds Critical Damage while Dread is invisible. The Wiki says invisibility from any source qualifies. The 3-enemy trigger and 5-second duration/history are not simulated; this snapshot applies only to direct single-target Burst and Burst Auto Optimize. Area coverage, finite TTK, and 5s DPS exclude it.
                        </p>
                        <a href="https://wiki.warframe.com/w/Unseen_Dread" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Unseen Dread</a>
                    </div>
                )}
                {(activeCalcWeapon?.name === "Flux Rifle" || activeCalcWeapon?.name === "Tenet Flux Rifle") &&
                    activeFluxOverdriveMaximumOscillatingStatusChancePercent > 0 && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                className="w-20 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            The selected rank's fixed additive Status Chance always applies. Enter the current 0–{fmt(activeFluxOverdriveMaximumOscillatingStatusChancePercent, 1)}% rank-capped oscillating value to multiply the resulting Status Chance for this direct Burst snapshot. The Wiki's short max-rank description (+150% to +250%) conflicts with its detailed rank table/notes; the planner follows the detailed values. Firing history and average oscillation over finite TTK, sustained DPS, and 5s DPS are not modeled, so those objectives use only the fixed rank bonus. Burst Auto Optimize uses this saved snapshot.
                        </p>
                        <a href="https://wiki.warframe.com/w/Flux_Overdrive" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Flux Overdrive</a>
                    </div>
                )}
                {activeCalcWeapon?.category === "Melee" &&
                    activeCalcWeapon.selectedAttackIsAreaDamage === false &&
                    activeCalcWeapon.multishot === 1 &&
                    activeEnergyChannelBonusDamagePerEnergy > 0 && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                className="w-20 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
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
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                className="w-24 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            Enter the incoming damage blocked before this Heavy Attack. Avenging Truth stores {fmt(activeAvengingTruthDamageAbsorptionFraction * 100, 0)}% of that value; the planner shows the raw stored amount separately for this direct single-target Burst snapshot. The Wiki places it after base-damage mods and before elemental bonuses, and says combo multiplies it. Its damage type and target-pool result are not assigned here, so the value does not change the target score, finite TTK, sustained/5-second DPS, or Auto Optimize. The Truth syndicate effect is also not modeled.
                        </p>
                        <a href="https://wiki.warframe.com/w/Avenging_Truth" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Avenging Truth</a>
                    </div>
                )}
                {(activeCalcWeapon?.name === "Catabolyst" || activeCalcWeapon?.name === "Coda Catabolyst") &&
                    activeCalcWeapon.selectedAttackName === "Primary" &&
                    activeCalcWeapon.selectedAttackIsAreaDamage === false && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            Enter 0–60 kills before this attack. With Critical Mutation equipped, each adds the selected rank's Critical Chance and Critical Damage up to +300% each. This static snapshot applies only to the direct Primary Burst row and Burst Auto Optimize; stack changes, reload grenades, finite TTK, and 5s DPS are not modeled.
                        </p>
                        <a href="https://wiki.warframe.com/w/Critical_Mutation" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Critical Mutation</a>
                    </div>
                )}
                {activeCalcWeapon?.name === "Battacor" &&
                    activeCalcWeapon.selectedAttackName === "Secondary Fire" &&
                    activeCalcWeapon.selectedAttackIsAreaDamage === false && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2">
                        <label className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                            />
                        </label>
                        {activeSentientBarrageSelected && (
                            <label className="mt-2 flex items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]">
                                <span>Sentient Barrage next-discharge bonus ready</span>
                                <input
                                    aria-label="Sentient Barrage next-discharge bonus ready"
                                    type="checkbox"
                                    checked={sentientBarrageNextDischargeReady}
                                    onChange={(event) => setSentientBarrageNextDischargeReady(event.target.checked)}
                                    className="h-4 w-4 rounded border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] text-sky-500 focus:ring-sky-500"
                                />
                            </label>
                        )}
                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            Enter 0–3 current charges; each stored charge multiplies Alt-Fire damage, and 0 charges means no discharge can fire. With Sentient Barrage equipped, check readiness to apply its selected-rank Critical Chance and Critical Damage bonus and suppress the explosion. This saved snapshot scores direct single-target Burst and Burst Auto Optimize only. Primary-fire kill/refill history, Punch Through, multiple targets, finite TTK, sustained DPS, and 5s DPS are not modeled{activeSentientBarrageSelected ? "; the ready checkbox represents the next-discharge bonus after reaching full charge." : "."}
                        </p>
                        <a href="https://wiki.warframe.com/w/Battacor" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">WARFRAME Wiki: Battacor</a>
                        {activeSentientBarrageSelected && <a href="https://wiki.warframe.com/w/Sentient_Barrage" target="_blank" rel="noreferrer" className="ml-2 mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2">Sentient Barrage</a>}
                    </div>
                )}
                {activeCalcWeapon?.category === 'Melee' && activeCalcWeapon.selectedAttackUsesSlamDamageBonus === true && (
                    <div className='basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 p-2'>
                        <label className='flex flex-wrap items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text)]'>
                            <span>Additional distinct Nira set pieces on your Warframe</span>
                            <input
                                aria-label='Additional Nira set mods on your Warframe'
                                type='number'
                                min={0}
                                max={2}
                                step={1}
                                value={externalNiraSetModCount}
                                onChange={(event) => setExternalNiraSetModCount(Math.max(0, Math.min(2, Math.floor(Number(event.target.value) || 0))))}
                                className='w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500'
                            />
                        </label>
                        <p className='mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]'>Each distinct Nira set piece adds 150% Slam Damage, up to three total pieces. It stacks additively with Seismic Wave and only affects melee slam attacks. Nira's Contempt is counted automatically when equipped on a compatible whip; count Nira's Anguish and Hatred worn on your Warframe.</p>
                        <a href='https://wiki.warframe.com/w/Nira%27s_Set' target='_blank' rel='noreferrer' className='mt-1 inline-block text-[10px] text-sky-400 underline underline-offset-2'>WARFRAME Wiki: Nira's Set</a>
                    </div>
                )}
                {sentientSurgeRefillPerKill > 0 && (
                    <p role="note" className="basis-full text-[10px] leading-relaxed text-[color:var(--wf-text-muted)]">
                        Sentient Surge uses Wiki-backed rank values automatically: this scenario assumes {sentientSurgeActiveTendrils.toFixed(1)} active tendrils (four maximum). Realistic uses a 70%-of-cap estimate. Tendrils reset on reload or an empty magazine; kill cadence and reset timing are not simulated. The {Math.round(sentientSurgeRefillPerKill * 100)}% kill refill comes from reserve ammo, and extra tendril damage against other targets is outside the single-target score.{" "}
                        <a href="https://wiki.warframe.com/w/Sentient_Surge" target="_blank" rel="noreferrer" className="underline decoration-[color:var(--wf-border-subtle)] underline-offset-2 hover:text-[color:var(--wf-text)]">WARFRAME Wiki: Sentient Surge</a>
                    </p>
                )}
                {(hasActiveProtonJet || hasActiveProtonSnap) && (
                    <p role="note" className="basis-full text-[10px] leading-relaxed text-[color:var(--wf-text-muted)]">
                        Proton Jet and Proton Snap use Wiki-backed rank values. Realistic assumes no wall-latch uptime; Fully stacked or Custom with at least one stack assumes the effect is active. {hasActiveProtonSnap ? `Proton Snap requires a ${(activeProtonSnapConditional?.activationDelaySeconds ?? 2).toFixed(0)}-second latch and lasts ${activeProtonSnapConditional?.durationSeconds.toFixed(0) ?? "the selected-rank duration"}; this build holds that state static and does not simulate latch cadence or expiry. ` : ""}
                        {hasActiveProtonJet && <a href="https://wiki.warframe.com/w/Proton_Jet" target="_blank" rel="noreferrer" className="underline decoration-[color:var(--wf-border-subtle)] underline-offset-2 hover:text-[color:var(--wf-text)]">WARFRAME Wiki: Proton Jet</a>}
                        {hasActiveProtonJet && hasActiveProtonSnap ? " · " : ""}
                        {hasActiveProtonSnap && <a href="https://wiki.warframe.com/w/Proton_Snap" target="_blank" rel="noreferrer" className="underline decoration-[color:var(--wf-border-subtle)] underline-offset-2 hover:text-[color:var(--wf-text)]">WARFRAME Wiki: Proton Snap</a>}
                    </p>
                )}
                {conditionalMode === "custom" && (
                    <label className="flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
                        <span>Maintained stacks per effect</span>
                        <input
                            type="number"
                            min={0}
                            max={10}
                            step={1}
                            value={externalConditionalStacks}
                            onChange={(event) => setExternalConditionalStacks(Math.max(0, Math.min(10, Math.floor(Number(event.target.value) || 0))))}
                            className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                        />
                    </label>
                )}
                <details
                    className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 px-2 py-1.5"
                    open={externalStatusTypesOpen}
                    onToggle={(event) => {
                        const nextOpen = event.currentTarget.open;
                        setExternalStatusTypesOpen((current) => current === nextOpen ? current : nextOpen);
                    }}
                >
                    <summary className="cursor-pointer text-[10px] font-medium text-[color:var(--wf-text)]">
                        External status types ({externalStatusTypes.length} selected)
                    </summary>
                    <p className="mt-1.5 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                        Assume these named statuses are already active and maintained by allies, abilities, or other sources. Wiki rules are applied automatically: target-immune damage statuses are ignored; Tau counts for Condition Overload and Cedo-style status passives, not Galvanized bonuses; selecting external Tau assumes one maintained stack for Status Chance vulnerability; Lifted and Knockdown cannot coexist. The finite encounter carries expected Tau applications between sequential projectiles as a mean-field estimate. Tau and forced procs are not amplified, and external status stack counts beyond one are not configurable here.
                    </p>
                    <div className="mt-2 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/50 p-2">
                        <label className="flex items-center gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                <p className="mt-1.5 flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">Heat Inherit source bonuses <InfoHint label="Heat Inherit details">The current Wiki describes Heat Inherit as a community mechanic and marks this section in progress. Later Heat DoT procs inherit the first source's Heat and faction bonuses; each later proc keeps its own base and Status Damage, and direct hits are unchanged. The external source's own damage and armor-strip history are not simulated; its starting Heat duration is treated as fresh. Leave both bonuses at 0% for a source with neither bonus. <a href="https://wiki.warframe.com/w/Damage/Heat_Damage" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Wiki source</a></InfoHint></p>
                                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    <label className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                                        />
                                    </label>
                                    <label className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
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
                            <label key={type} className="flex items-center gap-1.5 text-[10px] text-[color:var(--wf-text-muted)]">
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
                        <a href="https://wiki.warframe.com/w/Condition_Overload" target="_blank" rel="noreferrer" className="text-[10px] text-[color:var(--wf-text-dim)] underline decoration-[color:var(--wf-border-subtle)] underline-offset-2 hover:text-[color:var(--wf-text)]">WARFRAME Wiki: Condition Overload</a>
                        <a href="https://wiki.warframe.com/w/Galvanized_Aptitude" target="_blank" rel="noreferrer" className="text-[10px] text-[color:var(--wf-text-dim)] underline decoration-[color:var(--wf-border-subtle)] underline-offset-2 hover:text-[color:var(--wf-text)]">Galvanized Aptitude</a>
                        <a href="https://wiki.warframe.com/w/Status_Effects" target="_blank" rel="noreferrer" className="text-[10px] text-[color:var(--wf-text-dim)] underline decoration-[color:var(--wf-border-subtle)] underline-offset-2 hover:text-[color:var(--wf-text)]">Status Effects</a>
                    </span>
                </details>
                {weapon && compatMods.some((mod) =>
                    mod.path === SPRING_LOADED_BROADHEAD_PATH ||
                    mod.effectsByRank.some((effect) => effect.conditionalEffects?.some((conditional) =>
                        conditional.trigger === "whileNoEnemyWithinRange",
                    )),
                ) && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 px-2 py-2">
                        <label htmlFor="planner-target-distance" className="grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                            />
                            <span className="text-[color:var(--wf-text-dim)]">meters</span>
                        </label>
                        {compatMods.some((mod) => mod.path === SPRING_LOADED_BROADHEAD_PATH) && (
                            <p className="mt-1.5 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                                Spring-Loaded Broadhead's +40% value and rank-specific range threshold come from the Wiki automatically; the bonus applies to one projectile and its status DoT seed once. An empty distance keeps this condition inactive.
                            </p>
                        )}
                        {compatMods.some((mod) => mod.effectsByRank.some((effect) => effect.conditionalEffects?.some((conditional) => conditional.trigger === "whileNoEnemyWithinRange"))) && (
                            <p className="mt-1.5 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                                Range Advantage's +50% to +300% additive Damage and 10m threshold come from the Wiki automatically. It activates only beyond 10m; the single-target scenario assumes no other nearby enemies are present. An empty distance keeps the condition inactive.
                            </p>
                        )}
                        {compatMods.some((mod) => mod.path === SPRING_LOADED_BROADHEAD_PATH) && (
                            <a href="https://wiki.warframe.com/w/Spring-Loaded_Broadhead" target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-[color:var(--wf-text-dim)] underline decoration-[color:var(--wf-border-subtle)] underline-offset-2 hover:text-[color:var(--wf-text)]">
                                WARFRAME Wiki: Spring-Loaded Broadhead
                            </a>
                        )}
                        {compatMods.some((mod) => mod.effectsByRank.some((effect) => effect.conditionalEffects?.some((conditional) => conditional.trigger === "whileNoEnemyWithinRange"))) && (
                            <a href="https://wiki.warframe.com/w/Range_Advantage" target="_blank" rel="noreferrer" className="mt-1 ml-3 inline-block text-[10px] text-[color:var(--wf-text-dim)] underline decoration-[color:var(--wf-border-subtle)] underline-offset-2 hover:text-[color:var(--wf-text)]">
                                WARFRAME Wiki: Range Advantage
                            </a>
                        )}
                    </div>
                )}
                {falloffRelevantAttacks.length > 0 && (
                    <div className="basis-full rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-input)]/40 px-2 py-2">
                        <label htmlFor="planner-attack-falloff-distance" className="grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                            />
                            <span className="text-[color:var(--wf-text-dim)]">meters</span>
                        </label>
                        <p className="mt-1.5 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                            Direct attacks use player-to-target distance; area falloff uses distance from the blast center. A linked component attached to a struck enemy uses 0m. Leave blank to assume full damage without evaluating a range cap. Sourced hard caps count farther attacks as misses; unresolved ranges remain informational.
                        </p>
                        {selectedFalloffAttack?.pelletSpreadCone && (
                            <>
                                <label htmlFor="planner-target-radius" className="mt-2 grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-2 text-[10px] text-[color:var(--wf-text)]">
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
                                        className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                                    />
                                    <span className="text-[color:var(--wf-text-dim)]">meters</span>
                                </label>
                                <p className="mt-1.5 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                                    Buckshot estimates one idealized centered pellet plus the remaining pellets sampled uniformly by solid angle inside the Wiki's {selectedFalloffAttack.pelletSpreadCone.minimumSpreadDegrees}°–{selectedFalloffAttack.pelletSpreadCone.maximumSpreadDegrees}° cone. Both radius and distance are required. Accuracy changes and other unsupported spread modifiers disable this estimate; the manual estimate is single-target and never enables Auto Optimize.
                                </p>
                                {activeOverpressuredRoundsSelected && selectedFalloffAttack.name === "Buckshot" && (
                                    <div className="mt-2 rounded border border-amber-900/60 bg-amber-950/20 p-2">
                                        <p className="text-[10px] leading-relaxed text-amber-200">Overpressured Rounds spread assumption <InfoHint label="Overpressured Rounds spread details">Overpressured Rounds does not have a sourced numeric Spread Decrease. Enter the effective spread range you want to assume after a Rifle kill. The selected rank's sourced Falloff Distance bonus is applied to the entered Buckshot target distance for this same one-shot Burst snapshot. The prior kill, one-shot buff consumption, and repeat-fire timeline are not simulated. Finite TTK / 5s Avg DPS remain unavailable. <a href="https://wiki.warframe.com/w/Overpressured_Rounds" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Wiki source</a></InfoHint></p>
                                        <div className="mt-2 grid grid-cols-2 gap-2">
                                            <label className="text-[10px] text-[color:var(--wf-text)]">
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
                                                    className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                                                />
                                            </label>
                                            <label className="text-[10px] text-[color:var(--wf-text)]">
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
                                                    className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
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
                            <p key={attack.name} className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-muted)]">
                                <span className="text-[color:var(--wf-text)]">{attack.name}:</span>{" "}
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
                    <label className="flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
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
                    <label className="flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
                        <span>Melee combo tier</span>
                        <input
                            type="number"
                            min={1}
                            max={maxMeleeComboMultiplier}
                            step={1}
                            value={meleeComboMultiplier}
                            onChange={(event) => setMeleeComboMultiplier(clampMeleeComboMultiplier(weapon, Number(event.target.value) || 1))}
                            className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none"
                        />
                    </label>
                )}
                {weapon && usesMeleeDamageModel(weapon.category) && activeBuildHasTennokai && (
                    <label className="flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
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
                            className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none"
                        />
                    </label>
                )}
                {weapon && usesMeleeDamageModel(weapon.category) && activeBuildHasTennokai && (
                    <label className="flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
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
                            className="w-14 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-[color:var(--wf-text-strong)] outline-none"
                        />
                    </label>
                )}
                <span className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">
                    {conditionalMode === "realistic"
                        ? "Modeled trigger uptime (0% passive abilities)"
                        : conditionalMode === "initial"
                            ? "No conditional triggers active"
                            : conditionalMode === "fullyStacked"
                                ? "All triggers at max stacks"
                                : "Fixed external stack snapshot"}
                    <InfoHint label="Conditional mode details">
                        {conditionalMode === "realistic"
                            ? "Realistic uses modeled trigger assumptions; ability casts, airborne states, aim-gliding, and invisibility default to zero uptime. Fully stacked or external-stack scenarios can activate them."
                            : conditionalMode === "initial"
                                ? "No conditional trigger effects are active."
                                : conditionalMode === "fullyStacked"
                                    ? "Assumes every modeled trigger is active at its maximum stacks."
                                    : "Applies this maintained stack count to each conditional effect. Fixed-window scoring holds it for the full window without simulating how stacks were earned or expired."}
                    </InfoHint>
                </span>
            </div>
            {supportsKineticKiller && incarnonRecord && (
                <p className="mb-3 flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">
                    Kinetic Killer sets 4× base Critical Damage on slide contact <InfoHint label="Kinetic Killer details">Kinetic Killer sets base Critical Damage to 4× for any attack that contacts while sliding. This is a static contact-state assumption, not movement timing; Heavy Slams require sliding immediately before impact and have a narrow timing window. <a href={incarnonRecord.wikiUrl} target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Furax Incarnon Wiki</a></InfoHint>
                </p>
            )}
            {weapon?.hasGaleForceAmmoPassive && (
                <p className="mb-3 flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">
                    Gale Force infinite ammo active only when stacked <InfoHint label="Gale Force passive details">Gale Force provides Infinite Ammo for 4 seconds after a headshot kill or four headshots in one burst. Its trigger and refresh timing are not simulated. Perigale assumes it is maintained only in Fully stacked or Custom with at least one stack; while active, the build has no reloads or further first-shot Chamber bonus.</InfoHint>
                </p>
            )}
            {weapon && usesMeleeDamageModel(weapon.category) && (
                <p className="mb-3 flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">
                    Combo tier scales Heavy Attacks (default 1×) <InfoHint label="Melee combo model details">Combo tier is an explicit scenario input (1× by default). Initial state uses static Initial Combo mods and supported weapon passives, and ignores this field. Conditional Initial Combo bonuses apply when their selected state is active. Kill-triggered effects without a mechanic-specific model use shared uptime/stack estimates. Selected heavy attacks multiply damage by the active tier. The stats panel estimates points retained after one attack using equipped Heavy Attack Efficiency (capped at 90%). The separate Tennokai panel shows an expected repeated Normal Attack / Heavy Attack cycle when a Tennokai mod is equipped, with editable regular-hit cadence and optional successful blocks between cycles. Static Discharge (Prova) shows an optional manual spin/overhead cycle estimate with an editable first animation duration; it is excluded from Burst/TTK/DPS and Auto Optimize.</InfoHint>
                </p>
            )}
        </>
    );
}
