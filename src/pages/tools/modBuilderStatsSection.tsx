import type { RefObject } from "react";
import { type IncarnonTier, type IncarnonTierEntry } from "../../domain/catalog/incarnonCatalog";
import { emptyEffect, type ModEntry, type ModEffect } from "../../domain/catalog/modCatalog";
import { usesMeleeDamageModel, type WeaponEntry } from "../../domain/catalog/weaponCatalog";
import { type ArcaneEntry } from "../../domain/catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "../../domain/logic/arcaneEffects";
import { type BuildReasoning, getTargetProfileAssumptions, type OptimizeGoal, type TargetProfileOverride } from "../../domain/logic/buildOptimizer";
import { calculateBuild, calculateMeleeAverageDps, withoutBurstOnlyConditionalAssumptions, type ConditionalState } from "../../domain/logic/damageCalc";
import { getSentientIncisionDamageType } from "../../domain/logic/sentientIncision";
import { type ExternalStatusType } from "../../domain/logic/uniqueStatusRules";
import { WIKI_MELEE_STANCE_SOURCE_URL, WIKI_MELEE_STANCE_VERIFIED_AT } from "../../domain/catalog/meleeStanceCombos";
import { type calculateDirectDamageToInitialPools, type simulateDirectAttackSequence, type simulateExpectedWeaponEncounter } from "../../domain/logic/targetDamage";
import { type calculateTennokaiAttackTimeline } from "../../domain/logic/tennokaiTimeline";
import { type BuildMathBreakdown, GOAL_OPTIONS, actionRateLabel, averageDamageLabel, fmt, usesHitTerminology, type MeleeDpsInputState } from "./modBuilderExport";
import {
    BASIC_STAT_TOOLTIPS,
    BEAST_CLAW_CONDITIONING_WIKI_URL,
    BEAST_CLAW_ELEMENTAL_CONVERSION_WIKI_URL,
    COMBINED_ELEMENT_PARENTS,
    DAMAGE_TYPE_ICON,
    INCARNON_TIER_LABELS,
    SLOT_COUNT,
    STATUS_TIPS,
    actionUnitLabel,
    applyWeaponConfig,
    capitalizeDamageType,
    describeCritChance,
    describeCritMultiplier,
    describeLastShotMagazineInactiveReason,
    describeMultishot,
    describeStatusChance,
    displayMagazineValue,
    getBuilderDisplayModName,
    getTargetHitLocationProfile,
    hasBurstOnlyConditionalAssumption,
    makeSelectedAttackWeapon,
    type BuildCfg,
} from "./modBuilderHelpers";
import { CapBar, InlineStatRow, StatBadge } from "./modBuilderPanels";
import { DAMAGE_RULESET } from "../../domain/logic/damageRuleset";

export interface ModBuilderSidebarSectionProps {
    weapon: WeaponEntry;
    displayedCapacity: { total: number; used: number; remaining: number; over: boolean } | null;
    buildCfg: BuildCfg;
    activeMetrics: ReturnType<typeof calculateBuild> | null;
    selectedAttackIdx: number;
    setSelectedAttackIdx: (index: number) => void;
    infoTab: "stats" | "why";
    setInfoTab: (tab: "stats" | "why") => void;
    setShowMathWindow: (show: boolean) => void;
    showMathWindow: boolean;
    phantasmaAltFireModelNote: string | null;
    phantasmaChargeAmmo: number;
    setPhantasmaChargeAmmo: (ammo: number) => void;
    activeCalcWeapon: WeaponEntry | null;
    attackDamageRampNote: string | null;
    meleeDpsModelNote: string | null;
    meleeAverageDps: ReturnType<typeof calculateMeleeAverageDps> | null;
    meleeDpsInputs: MeleeDpsInputState | null;
    stanceMod: ModEntry | null;
    activeAttackDpsUnavailable: boolean;
    activeSustainedDpsUnavailable: boolean;
    activeOverpressuredRoundsSelected: boolean;
    activeSentientIncisionUnsupportedTarget: boolean;
    activeSentientIncisionOverguardTimelineLimit: boolean;
    finiteMetrics: ReturnType<typeof calculateBuild> | null;
    activeDamageTypeSources: Record<string, string>;
    goal: OptimizeGoal;
    activeTargetSummary: string;
    activeWeaponState: ReturnType<typeof applyWeaponConfig> | null;
    activeIncarnonUnsupportedLines: string[];
    activeIncarnonHasExpectedHitProcs: boolean;
    conditionalState: ConditionalState;
    activeBuildEffects: (ModEffect | null)[];
    expectedKillRatePerSecond: number | undefined;
    externalStatusTypeCount: number;
    externalStatusTypes: ExternalStatusType[];
    activeTargetAttackDamage: ReturnType<typeof calculateDirectDamageToInitialPools> | null;
    activeTargetAttackSequence: ReturnType<typeof simulateDirectAttackSequence> | null;
    activeAttackEventLabel: string;
    activeTargetEncounter: ReturnType<typeof simulateExpectedWeaponEncounter> | null;
    encounterTargetMetrics: ReturnType<typeof calculateBuild> | null;
    activeEncounterStatusSummary: string;
    activeBuildHasTennokai: boolean;
    tennokaiTimeline: ReturnType<typeof calculateTennokaiAttackTimeline> | null;
    tennokaiRegularHitsBetweenHeavy: number;
    tennokaiBlockedHitsBetweenHeavy: number;
    activeProcMixLabel: string;
    activeSentientIncisionSelected: boolean;
    activeTargetAssumptions: ReturnType<typeof getTargetProfileAssumptions>;
    displayedReasoning: BuildReasoning | null;
    reasoning: BuildReasoning | null;
}

export function ModBuilderSidebarSection({
    weapon,
    displayedCapacity,
    buildCfg,
    activeMetrics,
    selectedAttackIdx,
    setSelectedAttackIdx,
    infoTab,
    setInfoTab,
    showMathWindow,
    setShowMathWindow,
    phantasmaAltFireModelNote,
    phantasmaChargeAmmo,
    setPhantasmaChargeAmmo,
    activeCalcWeapon,
    attackDamageRampNote,
    meleeDpsModelNote,
    meleeAverageDps,
    meleeDpsInputs,
    stanceMod,
    activeAttackDpsUnavailable,
    activeSustainedDpsUnavailable,
    activeOverpressuredRoundsSelected,
    activeSentientIncisionUnsupportedTarget,
    activeSentientIncisionOverguardTimelineLimit,
    finiteMetrics,
    activeDamageTypeSources,
    goal,
    activeTargetSummary,
    activeWeaponState,
    activeIncarnonUnsupportedLines,
    activeIncarnonHasExpectedHitProcs,
    conditionalState,
    activeBuildEffects,
    expectedKillRatePerSecond,
    externalStatusTypeCount,
    externalStatusTypes,
    activeTargetAttackDamage,
    activeTargetAttackSequence,
    activeAttackEventLabel,
    activeTargetEncounter,
    encounterTargetMetrics,
    activeEncounterStatusSummary,
    activeBuildHasTennokai,
    tennokaiTimeline,
    tennokaiRegularHitsBetweenHeavy,
    tennokaiBlockedHitsBetweenHeavy,
    activeProcMixLabel,
    activeSentientIncisionSelected,
    activeTargetAssumptions,
    displayedReasoning,
    reasoning,
}: ModBuilderSidebarSectionProps) {
    return (
                                    <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] overflow-hidden">
                                        <div className="border-b border-[color:var(--wf-border-subtle)] px-4 py-3">
                                            <div className="flex items-center justify-between">
                                                <div className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--wf-warning)]">Capacity</div>
                                                {displayedCapacity && (
                                                    <div className="font-mono text-lg">
                                                        <span className={displayedCapacity.over ? "text-red-400" : "text-[color:var(--wf-warning)]"}>{displayedCapacity.used}</span>
                                                        <span className="text-[color:var(--wf-text-disabled)]">/</span>
                                                        <span className="text-[color:var(--wf-text)]">{displayedCapacity.total}</span>
                                                    </div>
                                                )}
                                            </div>
                                            {displayedCapacity && (
                                                <>
                                                    <div className="mt-2">
                                                        <CapBar used={displayedCapacity.used} total={displayedCapacity.total} over={displayedCapacity.over} />
                                                    </div>
                                                    <div className="mt-2 flex items-center justify-between text-[10px] text-[color:var(--wf-text-dim)]">
                                                        <span>{displayedCapacity.remaining >= 0 ? `${displayedCapacity.remaining} remaining` : `${Math.abs(displayedCapacity.remaining)} over`}</span>
                                                        <span>{buildCfg.hasCatalyst ? "Catalyzed" : "Uncatalyzed"} · MR {buildCfg.masteryRank}</span>
                                                    </div>
                                                </>
                                            )}
                                        </div>

                                        {activeMetrics && (
                                            <div className="space-y-4 px-4 py-4">
                                                {weapon.attacks.length > 1 && (
                                                    <div className="space-y-2">
                                                        <div className="text-[10px] uppercase tracking-[0.2em] text-[color:var(--wf-text-dim)]">Attack Mode</div>
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {weapon.attacks.map((atk, i) => (
                                                                <button
                                                                    key={atk.name}
                                                                    onClick={() => setSelectedAttackIdx(i)}
                                                                    className={[
                                                                        "rounded-full border px-2.5 py-1 text-[10px] transition-colors",
                                                                        selectedAttackIdx === i
                                                                            ? "border-sky-400/60 bg-sky-950/40 text-sky-200"
                                                                            : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)]",
                                                                    ].join(" ")}
                                                                >
                                                                    {atk.name}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                                <div className="flex gap-1.5">
                                                    {([
                                                        ["stats", "Weapon Stats"],
                                                        ["why", "Why This Build"],
                                                    ] as const).map(([key, label]) => (
                                                        <button
                                                            key={key}
                                                            onClick={() => setInfoTab(key)}
                                                            className={[
                                                                "rounded-full border px-2.5 py-1 text-[10px] transition-colors",
                                                                infoTab === key
                                                                    ? "border-sky-400/60 bg-sky-950/40 text-sky-200"
                                                                    : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)]",
                                                            ].join(" ")}
                                                        >
                                                            {label}
                                                        </button>
                                                    ))}
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowMathWindow(true)}
                                                        className={[
                                                            "rounded-full border px-2.5 py-1 text-[10px] transition-colors",
                                                            showMathWindow
                                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-info)]",
                                                        ].join(" ")}
                                                    >
                                                        Open Math
                                                    </button>
                                                </div>

                                                {infoTab === "stats" && (
                                                    <>
                                                        {phantasmaAltFireModelNote && (
                                                            <div className="space-y-2 rounded-md border border-amber-700/50 bg-amber-950/20 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">
                                                                <div role="note">
                                                                    <span className="font-semibold">Phantasma alt-fire estimate:</span> {phantasmaAltFireModelNote}
                                                                </div>
                                                                <label className="flex flex-wrap items-center gap-2">
                                                                    <span className="font-semibold">Charge ammo per attack</span>
                                                                    <input
                                                                        aria-label="Phantasma charge ammo per attack"
                                                                        type="number"
                                                                        min={2}
                                                                        max={Math.max(2, Math.floor(activeMetrics?.modded.magazineSize ?? activeCalcWeapon?.magazineSize ?? 2))}
                                                                        step={1}
                                                                        value={Math.min(phantasmaChargeAmmo, Math.max(2, Math.floor(activeMetrics?.modded.magazineSize ?? activeCalcWeapon?.magazineSize ?? 2)))}
                                                                        onChange={(event) => {
                                                                            const maxAmmo = Math.max(2, Math.floor(activeMetrics?.modded.magazineSize ?? activeCalcWeapon?.magazineSize ?? 2));
                                                                            const nextAmmo = Number(event.target.value);
                                                                            setPhantasmaChargeAmmo(Number.isFinite(nextAmmo)
                                                                                ? Math.max(2, Math.min(maxAmmo, Math.round(nextAmmo)))
                                                                                : 2);
                                                                        }}
                                                                        className="w-20 rounded border border-amber-800/70 bg-[color:var(--wf-surface-input)] px-2 py-1 text-xs text-amber-100"
                                                                    />
                                                                    <span>
                                                                        {fmt(activeMetrics?.modded.chargeTimeSeconds ?? 0, 3)} s at 11 ammo/s · {fmt(activeMetrics?.modded.totalDamage ?? 0)} selected-row damage
                                                                    </span>
                                                                </label>
                                                            </div>
                                                        )}
                                                        {attackDamageRampNote && (
                                                            <div role="note" className="rounded-md border border-amber-700/50 bg-amber-950/20 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">
                                                                <span className="font-semibold">Attack damage ramp:</span> {attackDamageRampNote}
                                                            </div>
                                                        )}
                                                        {meleeDpsModelNote && (
                                                            <div role="note" className="rounded-md border border-amber-700/50 bg-amber-950/20 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">
                                                                <span className="font-semibold">Melee DPS estimate:</span> {meleeDpsModelNote}
                                                            </div>
                                                        )}
                                                {weapon && usesMeleeDamageModel(weapon.category) && (
                                                    <div className="rounded-md border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-3 space-y-2">
                                                        <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text)]">Wiki stance DPS estimate</div>
                                                        {meleeAverageDps ? (
                                                            <div className="space-y-1 text-[11px] text-sky-200">
                                                                <p>{meleeDpsInputs?.stanceName} · Neutral: {meleeDpsInputs?.comboName}</p>
                                                                <p>{fmt(meleeDpsInputs?.totalDamageMultiplier ?? 0, 2)}× direct + {fmt(meleeDpsInputs?.totalSlashProcMultiplier ?? 0, 2)}× forced Slash · {fmt(meleeDpsInputs?.baseComboLengthSeconds ?? 0, 2)}s approximate combo</p>
                                                                <p>{fmt(meleeAverageDps.directDamage)} direct + {fmt(meleeAverageDps.forcedSlashDamage)} forced Slash DoT = {fmt(meleeAverageDps.averageHit)} average combo damage · {fmt(meleeAverageDps.averageDps)} stance-average DPS</p>
                                                            </div>
                                                        ) : (
                                                            <p className="text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                                                                {stanceMod
                                                                    ? `The Wiki has no timed Neutral combo for ${stanceMod.name}; no stance estimate is shown.`
                                                                    : "Select a stance to calculate its Wiki-backed Neutral combo estimate automatically."}
                                                            </p>
                                                        )}
                                                        <a
                                                            href={WIKI_MELEE_STANCE_SOURCE_URL}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className="inline-block text-[10px] text-[color:var(--wf-text-muted)] underline decoration-slate-600 underline-offset-2 hover:text-[color:var(--wf-text)]"
                                                        >
                                                            Warframe Wiki stance comparison · checked {WIKI_MELEE_STANCE_VERIFIED_AT}
                                                        </a>
                                                    </div>
                                                )}
                                                        <div>
                                                            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-yellow-300">Primary</div>
                                                            <div className="space-y-1.5 text-sm">
                                                                {[
                                                                    {
                                                                        label: usesHitTerminology(weapon.category) ? "Attack Speed" : "Fire Rate",
                                                                        value: `${activeMetrics.modded.fireRate.toFixed(2)}`,
                                                                        tooltip: `${usesHitTerminology(weapon.category) ? BASIC_STAT_TOOLTIPS.attackSpeed : BASIC_STAT_TOOLTIPS.fireRate}\n\nAt the current value, this build performs about ${activeMetrics.modded.fireRate.toFixed(2)} ${usesHitTerminology(weapon.category) ? "attacks" : "attack events"} per second.`,
                                                                    },
                                                                    {
                                                                        label: "Magazine",
                                                                        value: displayMagazineValue(weapon, activeMetrics.modded.magazineSize),
                                                                        tooltip: `${BASIC_STAT_TOOLTIPS.magazine}\n\nThe current effective value is ${displayMagazineValue(weapon, activeMetrics.modded.magazineSize)}.`,
                                                                    },
                                                                    {
                                                                        label: "Reload",
                                                                        value: `${activeMetrics.modded.reloadTime.toFixed(2)}s`,
                                                                        tooltip: `${BASIC_STAT_TOOLTIPS.reload}\n\nThe current effective reload time is ${activeMetrics.modded.reloadTime.toFixed(2)}s.`,
                                                                    },
                                                                    {
                                                                        label: activeMetrics.modded.pelletHitEstimate ? "Expected pellet hits" : "Multishot",
                                                                        value: `${activeMetrics.modded.multishot.toFixed(2)}`,
                                                                        tooltip: activeMetrics.modded.pelletHitEstimate
                                                                            ? `Experimental centered-target estimate: ${fmt(activeMetrics.modded.pelletHitEstimate.nominalExpectedHits, 2)} expected hits from ${fmt(activeMetrics.modded.pelletHitEstimate.pelletsFired, 2)} fired pellets. Spread-endpoint range: ${fmt(activeMetrics.modded.pelletHitEstimate.minimumExpectedHits, 2)}–${fmt(activeMetrics.modded.pelletHitEstimate.maximumExpectedHits, 2)}. Assumes one idealized center pellet plus uniform solid-angle sampling for the rest.`
                                                                            : `${BASIC_STAT_TOOLTIPS.multishot}\n\n${describeMultishot(activeMetrics.modded.multishot)}`,
                                                                    },
                                                                    {
                                                                        label: "Burst DPS",
                                                                        value: activeAttackDpsUnavailable ? "Unavailable" : fmt(activeMetrics.burstDPS),
                                                                        tooltip: activeAttackDpsUnavailable
                                                                            ? "This attack is reference-only with the current inputs. Target damage and DPS are unavailable; see the attack note for supported ways to enable a bounded single-target estimate."
                                                                        : `${BASIC_STAT_TOOLTIPS.burstDps}\n\nAt the current values, burst DPS is ${fmt(activeMetrics.burstDPS)}.${activeMetrics.modded.strainInfectionCritDamageBonus > 0 ? `\n\nStrain Infection Burst scoring assumes ${activeMetrics.modded.strainInfectionCystsAtImpact}/8 active cysts at impact and keeps that count static within the calculation. Cyst timing and average uptime are not modeled.` : ""}${activeMetrics.modded.strainFeverDamageBonus > 0 ? `\n\nStrain Fever Burst scoring assumes ${activeMetrics.modded.strainInfectionCystsAtImpact}/8 active cysts at impact and adds +${fmt(activeMetrics.modded.strainFeverDamageBonus * 100, 0)}% additive Damage. The selected count stays static; cyst growth, eruption timing, and average uptime are not modeled.` : ""}${activeMetrics.modded.dreadfulKillshotBonus > 0 ? `\n\nDreadful Killshot Burst scoring assumes ${fmt(activeMetrics.modded.dreadfulKillshotCurrentHealth)} current Warframe Health and applies +${fmt(activeMetrics.modded.dreadfulKillshotBonus * 100, 0)}% additive Damage and Status Chance. The snapshot is held static; health buffs and damage taken are not simulated.` : ""}${activeMetrics.modded.deadlyManeuversHeadshotCritChanceBonus > 0 ? `\n\nDeadly Maneuvers assumes ${activeMetrics.modded.deadlyManeuversShotsRemaining} buffed shot(s) remain after a dodge. The listed rank bonus applies multiplicatively after other bonuses to headshot Critical Chance; Burst averages the next two shots at the configured headshot share. Dodge and shot history are not simulated.` : ""}${weapon.weaponType.trim().toLowerCase() === "bow" ? "\n\nCharged bow shots use charge cadence and exclude the post-shot reload; uncharged shots use the reload delay." : ""}${meleeDpsModelNote ? `\n\n${meleeDpsModelNote}` : ""}${phantasmaAltFireModelNote ? `\n\n${phantasmaAltFireModelNote}` : ""}${attackDamageRampNote ? `\n\n${attackDamageRampNote}` : ""}`,
                                                                    },
                                                                    {
                                                                        label: "Sustained DPS",
                                                                        value: activeSustainedDpsUnavailable ? "Unavailable" : fmt(finiteMetrics?.sustainedDPS ?? activeMetrics.sustainedDPS),
                                                                        tooltip: activeSustainedDpsUnavailable
                                                                            ? activeOverpressuredRoundsSelected && activeCalcWeapon?.selectedAttackName === "Buckshot"
                                                                                ? "Overpressured Rounds' next-shot buff and kill-based magazine restore require attack history. The manually entered post-kill spread plus sourced Falloff Distance snapshot can affect one Burst event; sustained DPS is unavailable."
                                                                                : activeSentientIncisionUnsupportedTarget
                                                                                    ? "Sentient Incision needs a supported target faction or active Overguard to resolve its adaptive damage type."
                                                                                : activeSentientIncisionOverguardTimelineLimit
                                                                                    ? "Burst uses the initial Corrosive snapshot. Sustained DPS is unavailable because the element changes when Overguard breaks."
                                                                                : "This attack is reference-only with the current inputs. Target damage and DPS are unavailable; see the attack note for supported ways to enable a bounded single-target estimate."
                                                                            : `${BASIC_STAT_TOOLTIPS.sustainedDps}\n\nAt the current values, sustained DPS is ${fmt(finiteMetrics?.sustainedDPS ?? activeMetrics.sustainedDPS)}.${activeMetrics.modded.strainInfectionCritDamageBonus > 0 ? "\n\nThe Strain Infection Burst-at-impact cyst assumption is excluded because cyst timing and uptime are not modeled." : ""}${activeMetrics.modded.strainFeverDamageBonus > 0 ? "\n\nStrain Fever's active-cyst Damage snapshot is excluded because cyst growth, eruption timing, and average uptime are not modeled." : ""}${activeMetrics.modded.dreadfulKillshotBonus > 0 ? "\n\nThe Dreadful Killshot current-Health snapshot is excluded from sustained scoring." : ""}${meleeDpsModelNote ? `\n\n${meleeDpsModelNote}` : ""}${phantasmaAltFireModelNote ? `\n\n${phantasmaAltFireModelNote}` : ""}${attackDamageRampNote ? `\n\n${attackDamageRampNote}` : ""}`,
                                                                    },
                                                                ].map((row) => (
                                                                    <InlineStatRow
                                                                        key={row.label}
                                                                        label={row.label}
                                                                        value={row.value}
                                                                        tooltip={row.tooltip}
                                                                    />
                                                                ))}
                                                            </div>
                                                        </div>

                                                        <div>
                                                            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-yellow-300">Damage</div>
                                                            <div className="space-y-1.5 text-sm">
                                                                {[
                                                                    {
                                                                        label: "Critical Chance",
                                                                        value: `${fmt(activeMetrics.modded.critChance * 100, 1)}%`,
                                                                        tooltip: `${BASIC_STAT_TOOLTIPS.criticalChance}\n\n${describeCritChance(activeMetrics.modded.critChance)}`,
                                                                    },
                                                                    {
                                                                        label: "Critical Damage",
                                                                        value: `${activeMetrics.modded.critMultiplier.toFixed(1)}x`,
                                                                        tooltip: `${BASIC_STAT_TOOLTIPS.criticalDamage}\n\n${describeCritMultiplier(activeMetrics.modded.critChance, activeMetrics.modded.critMultiplier)}`,
                                                                    },
                                                                    {
                                                                        label: "Status",
                                                                        value: `${fmt(activeMetrics.modded.statusChance * 100, 1)}%`,
                                                                        tooltip: `${BASIC_STAT_TOOLTIPS.statusChance}\n\n${describeStatusChance(activeMetrics.modded.statusChance)}`,
                                                                    },
                                                                ].map((row) => (
                                                                    <InlineStatRow
                                                                        key={row.label}
                                                                        label={row.label}
                                                                        value={row.value}
                                                                        tooltip={row.tooltip}
                                                                    />
                                                                ))}
                                                                {Object.entries(activeMetrics.modded.rawDamageBreakdown)
                                                                    .filter(([, value]) => value > 0)
                                                                    .sort((a, b) => b[1] - a[1])
                                                                    .map(([type, value]) => {
                                                                        const quantizedValue = activeMetrics.modded.damageBreakdown[type as keyof typeof activeMetrics.modded.damageBreakdown] ?? 0;
                                                                        const damageShare = activeMetrics.modded.totalDamage > 0 ? quantizedValue / activeMetrics.modded.totalDamage : 0;
                                                                        const actualProcChance = damageShare * activeMetrics.modded.statusChance;
                                                                        const tooltip = [
                                                                            STATUS_TIPS[type] ?? `${capitalizeDamageType(type)} status effect.`,
                                                                            `Actual proc chance: ${fmt(actualProcChance * 100, 1)}% (${fmt(activeMetrics.modded.statusChance * 100, 1)}% status chance × ${fmt(damageShare * 100, 1)}% damage share). ${activeDamageTypeSources[type] ?? `${capitalizeDamageType(type)} is present in the current damage mix.`}`,
                                                                        ].join("\n\n");
                                                                        const dmgIcon = DAMAGE_TYPE_ICON[type];
                                                                        const parents = COMBINED_ELEMENT_PARENTS[type];
                                                                        const dmgLabel = (
                                                                            <span className="flex items-center gap-1">
                                                                                {dmgIcon && <img src={dmgIcon} alt={type} className="w-4 h-4 shrink-0" />}
                                                                                <span>{capitalizeDamageType(type)}</span>
                                                                                {parents && (
                                                                                    <span className="flex items-center gap-0.5 text-[color:var(--wf-text-dim)] opacity-70">
                                                                                        <span>(</span>
                                                                                        {DAMAGE_TYPE_ICON[parents[0]] && <img src={DAMAGE_TYPE_ICON[parents[0]]} alt={parents[0]} className="w-3.5 h-3.5" />}
                                                                                        <span>+</span>
                                                                                        {DAMAGE_TYPE_ICON[parents[1]] && <img src={DAMAGE_TYPE_ICON[parents[1]]} alt={parents[1]} className="w-3.5 h-3.5" />}
                                                                                        <span>)</span>
                                                                                    </span>
                                                                                )}
                                                                            </span>
                                                                        );
                                                                        return (
                                                                            <InlineStatRow
                                                                                key={type}
                                                                                label={dmgLabel}
                                                                                value={fmt(value, 1)}
                                                                                sub={fmt(actualProcChance * 100, 1) + "%"}
                                                                                tooltip={tooltip}
                                                                                labelClassName={[
                                                                                    "capitalize",
                                                                                    type === "viral" ? "text-lime-300" :
                                                                                    type === "heat" ? "text-[color:var(--wf-warning)]" :
                                                                                    type === "cold" ? "text-[color:var(--wf-info)]" :
                                                                                    type === "electricity" ? "text-violet-300" :
                                                                                    type === "toxin" ? "text-emerald-300" :
                                                                                    type === "slash" ? "text-red-300" :
                                                                                    type === "puncture" ? "text-yellow-100" :
                                                                                    type === "impact" ? "text-blue-300" :
                                                                                    "text-sky-200/80",
                                                                                ].join(" ")}
                                                                            />
                                                                        );
                                                                    })}
                                                                {activeMetrics.modded.physicalDamageConversion && (
                                                                    <div role="note" className="mt-2 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                                                                        Beast Claw Conditioning converts all base physical damage to {capitalizeDamageType(activeMetrics.modded.physicalDamageConversion)}; elemental damage is unchanged.{" "}
                                                                        <a href={BEAST_CLAW_CONDITIONING_WIKI_URL[activeMetrics.modded.physicalDamageConversion]} target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki</a>
                                                                    </div>
                                                                )}
                                                                {activeMetrics.modded.elementalDamageConversion && (
                                                                    <div role="note" className="mt-2 text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                                                                        Beast Claw elemental conversion changes primary elemental damage to {capitalizeDamageType(activeMetrics.modded.elementalDamageConversion)}. Radiation/Magnetic and other secondary damage stay separate; Momentous Bond's separate bonus is not converted.{" "}
                                                                        <a href={BEAST_CLAW_ELEMENTAL_CONVERSION_WIKI_URL[activeMetrics.modded.elementalDamageConversion]} target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki</a>
                                                                    </div>
                                                                )}
                                                                <div className="pt-1 text-base">
                                                                    <InlineStatRow
                                                                        label="Arsenal Total"
                                                                        value={fmt(activeMetrics.modded.arsenalDamage, 1)}
                                                                        tooltip={BASIC_STAT_TOOLTIPS.totalDamage}
                                                                        labelClassName="text-sky-100"
                                                                    />
                                                                </div>
                                                                {activeCalcWeapon?.selectedAttackUsesMeleeComboMultiplier && (
                                                                    <div role="note" className="mt-2 rounded-md border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-[11px] leading-relaxed text-[color:var(--wf-text)]">
                                                                        <div className="font-semibold text-[color:var(--wf-text)]">After one Heavy Attack</div>
                                                                        <div>
                                                                            {fmt(activeMetrics.modded.meleeComboPointsBeforeHeavyAttack, 1)} combo points × {fmt(activeMetrics.modded.heavyAttackEfficiency * 100, 1)}% efficiency = {fmt(activeMetrics.modded.meleeComboPointsAfterHeavyAttack, 1)} retained points ({fmt(activeMetrics.modded.meleeComboMultiplierAfterHeavyAttack, 0)}× tier).
                                                                        </div>
                                                                        <div className="text-[color:var(--wf-text-dim)]">Uses the minimum points for the entered tier unless Initial Combo supplies the active tier. The direct-hit TTK applies retention and 40 points/s Initial Combo recovery; it excludes combo gained by the attack. DPS, finite status encounter, and optimizer scoring still hold the starting tier.</div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </>
                                                )}

                                                {infoTab === "why" && (
                                                    <div className="space-y-3">
                                                        <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-3 space-y-2">
                                                            <div className="text-[10px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Score assumptions</div>
                                                            <div className="grid gap-x-4 gap-y-1.5 text-[10px] text-[color:var(--wf-text-muted)] sm:grid-cols-2">
                                                                <div><span className="text-[color:var(--wf-text-dim)]">Objective:</span> {GOAL_OPTIONS.find((option) => option.key === goal)?.label ?? goal}</div>
                                                                <div><span className="text-[color:var(--wf-text-dim)]">Target:</span> {activeTargetSummary}</div>
                                                                <div><span className="text-[color:var(--wf-text-dim)]">Attack:</span> {weapon.attacks[selectedAttackIdx]?.name ?? "Normal attack"}</div>
                                                                {activeCalcWeapon?.selectedAttackAutoSpoolTimingLimitation && (
                                                                    <div role="note" className="sm:col-span-2 text-amber-200">
                                                                        <span className="font-semibold">Finite Auto-Spool timing unavailable:</span> {activeCalcWeapon.selectedAttackAutoSpoolTimingLimitation.reason} Expected TTK and finite attack sequences are withheld; steady-state stats continue to use the fully spooled Arsenal rate. {" "}
                                                                        <a href={activeCalcWeapon.selectedAttackAutoSpoolTimingLimitation.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">Wiki source</a>
                                                                    </div>
                                                                )}
                                                                {activeCalcWeapon?.selectedAttackIsIncarnon && activeCalcWeapon.selectedAttackIncarnonAmmoCapacity !== undefined && (
                                                                    <div className="sm:col-span-2">
                                                                        <span className="text-[color:var(--wf-text-dim)]">Incarnon ammo:</span> one full transformation, {fmt(activeCalcWeapon.selectedAttackIncarnonAmmoCapacity, 0)} rounds. The finite encounter stops at this limit; burst attacks count individual rounds, and charge-building/reversion are not simulated.{" "}
                                                                        {activeCalcWeapon.selectedAttackIncarnonAmmoCapacitySourceUrl && (
                                                                            <a href={activeCalcWeapon.selectedAttackIncarnonAmmoCapacitySourceUrl} target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Wiki source</a>
                                                                        )}
                                                                    </div>
                                                                )}
                                                                {activeCalcWeapon?.selectedAttackAmmoCostModelNote && (
                                                                    <div className="sm:col-span-2"><span className="text-[color:var(--wf-text-dim)]">Ammo-cost assumption:</span> {activeCalcWeapon.selectedAttackAmmoCostModelNote}</div>
                                                                )}
                                                                {activeWeaponState?.appliedIncarnonOptions.length ? (
                                                                    <div className="sm:col-span-2">
                                                                        <span className="text-[color:var(--wf-text-dim)]">Incarnon path:</span> {activeWeaponState.appliedIncarnonOptions.map((option) => option.name).join(" · ")} · modeled effects only
                                                                    </div>
                                                                ) : null}
                                                                {activeIncarnonUnsupportedLines.length > 0 && (
                                                                    <div className="sm:col-span-2 text-amber-200">
                                                                        <span className="font-semibold">Incarnon effects excluded from this score:</span> {activeIncarnonUnsupportedLines.join(" · ")}
                                                                    </div>
                                                                )}
                                                                {activeIncarnonHasExpectedHitProcs && (
                                                                    <div className="sm:col-span-2">
                                                                        <span className="text-[color:var(--wf-text-dim)]">Stochastic Incarnon effect:</span> damage uses its probability-weighted mean; individual per-shot proc streaks are not simulated.
                                                                    </div>
                                                                )}
                                                                <div><span className="text-[color:var(--wf-text-dim)]">Conditional state:</span> {conditionalState.mode}</div>
                                                                {conditionalState.mode === "realistic" && activeCalcWeapon?.selectedAttackIsAreaDamage !== true && activeBuildEffects.some((effect) =>
                                                                    effect?.conditionalEffects?.some((conditional) =>
                                                                        conditional.trigger === "onKill" && (conditional.stats.directDamagePerStatusBonus ?? 0) > 0,
                                                                    ) === true,
                                                                ) && (
                                                                    <div className="sm:col-span-2">
                                                                        <span className="text-[color:var(--wf-text-dim)]">Galvanized per-status kill cadence:</span>{" "}
                                                                        {expectedKillRatePerSecond && expectedKillRatePerSecond > 0
                                                                            ? `${fmt(1 / expectedKillRatePerSecond, 3)}s per repeated-target kill`
                                                                            : "unavailable for this attack/target"}; assumes repeated identical targets and a kill from the weapon with the mod. The Wiki timeout removes one stack and resets its timer; individual kill history and outside kill sources are not simulated. <a href="https://wiki.warframe.com/w/Galvanized_Mods" target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">WARFRAME Wiki</a>
                                                                    </div>
                                                                )}
                                                                {(externalStatusTypeCount > 0 || externalStatusTypes.length > 0) && (
                                                                    <div><span className="text-[color:var(--wf-text-dim)]">External status assumption:</span> {externalStatusTypes.length > 0 ? externalStatusTypes.join(" · ") + " maintained throughout the encounter" : "none named"}{externalStatusTypeCount > 0 ? ` · ${externalStatusTypeCount} legacy unnamed type(s), Condition Overload only` : ""}</div>
                                                                )}
                                                                {usesMeleeDamageModel(weapon.category) && (
                                                                    <div><span className="text-[color:var(--wf-text-dim)]">Melee combo:</span> {fmt(activeMetrics?.modded.meleeComboMultiplier ?? 1, 0)}× for combo-scaled mods</div>
                                                                )}
                                                                {activeMetrics && (
                                                                    <>
                                                                        <div><span className="text-[color:var(--wf-text-dim)]">Selected-state fresh-target crit:</span> {fmt((activeMetrics?.modded.critChance ?? 0) * 100, 1)}% at {fmt(activeMetrics?.modded.critMultiplier ?? 1, 2)}× · expected tier {fmt(activeMetrics?.modded.averageCritTier ?? 0, 2)}{activeMetrics.modded.strainInfectionCritDamageBonus > 0 ? ` · Burst assumes ${activeMetrics.modded.strainInfectionCystsAtImpact}/8 cysts at impact` : ""}{activeMetrics.modded.dreadfulKillshotBonus > 0 ? ` · Burst assumes Dreadful Killshot at ${fmt(activeMetrics.modded.dreadfulKillshotCurrentHealth)} Health` : ""}</div>
                                                                        {activeMetrics.modded.strainFeverDamageBonus > 0 && (
                                                                            <div className="sm:col-span-2"><span className="text-[color:var(--wf-text-dim)]">Strain Fever Burst damage snapshot:</span> {activeMetrics.modded.strainInfectionCystsAtImpact}/8 active cysts · +{fmt(activeMetrics.modded.strainFeverDamageBonus * 100, 0)}% additive Damage on Helminth Claws. Cyst growth and uptime are not modeled.</div>
                                                                        )}
                                                                        {activeMetrics.modded.deadlyManeuversHeadshotCritChanceBonus > 0 && (
                                                                            <div className="sm:col-span-2"><span className="text-[color:var(--wf-text-dim)]">Deadly Maneuvers Burst snapshot:</span> {activeMetrics.modded.deadlyManeuversShotsRemaining} buffed shot(s) remain · ×{fmt(1 + activeMetrics.modded.deadlyManeuversHeadshotCritChanceBonus, 0)} headshot Critical Chance on each buffed shot · configured headshot share {fmt((activeMetrics.modded.hitLocation.headshotRate ?? 0) * 100, 1)}%. The next two shots are averaged.</div>
                                                                        )}
                                                                        {activeMetrics.modded.criticalPrecisionCritChanceBonus > 0 && (
                                                                            <div className="sm:col-span-2"><span className="text-[color:var(--wf-text-dim)]">Critical Precision Burst snapshot:</span> {activeMetrics.modded.criticalPrecisionHeadshotProjectiles} prior headshot projectiles · +{fmt(activeMetrics.modded.criticalPrecisionCritChanceBonus * 100, 1)}% base Critical Chance, additive with similar mods and capped at +500%. Missed-burst decay is not modeled.</div>
                                                                        )}
                                                                        {activeMetrics.modded.unseenDreadCritDamageBonus > 0 && (
                                                                            <div className="sm:col-span-2"><span className="text-[color:var(--wf-text-dim)]">Unseen Dread Burst snapshot:</span> Dread is assumed invisible · +{fmt(activeMetrics.modded.unseenDreadCritDamageBonus * 100, 0)}% Critical Damage. The three-enemy trigger and five-second duration are not simulated.</div>
                                                                        )}
                                                                        {activeMetrics.modded.criticalMutationBonus > 0 && (
                                                                            <div className="sm:col-span-2"><span className="text-[color:var(--wf-text-dim)]">Critical Mutation Burst snapshot:</span> {activeMetrics.modded.criticalMutationPriorKills} prior kills · +{fmt(activeMetrics.modded.criticalMutationBonus * 100, 0)}% Critical Chance and Critical Damage, capped at +300% each. Stack changes are not simulated.</div>
                                                                        )}
                                                                        <div><span className="text-[color:var(--wf-text-dim)]">{activeAttackDpsUnavailable ? "Reference per-attack damage:" : "Selected-state direct/attack:"}</span> {fmt(activeMetrics?.modded.averageShotDamage ?? 0)} {activeAttackDpsUnavailable ? "mean damage, not scored" : "mean damage before target pools"}</div>
                                                                        {activeTargetAttackDamage && (
                                                                            <div className="sm:col-span-2">
                                                                                <span className="text-[color:var(--wf-text-dim)]">Selected-state damage to initial pools:</span>{" "}
                                                                                {fmt(activeTargetAttackDamage.totalDamage)} capped mean damage/attack · {activeTargetAttackDamage.activePool}{" "}
                                                                                (Overguard {fmt(activeTargetAttackDamage.damageByPool.overguard)}, Shields {fmt(activeTargetAttackDamage.damageByPool.shields)}, Health {fmt(activeTargetAttackDamage.damageByPool.health)})
                                                                            </div>
                                                                        )}
                                                                        {activeTargetAttackSequence && (
                                                                            <div className="sm:col-span-2">
                                                                                <span className="text-[color:var(--wf-text-dim)]">{hasBurstOnlyConditionalAssumption(conditionalState) ? "Finite direct-hit-only sequence (Burst-only assumptions excluded):" : "Selected-state direct-hit-only sequence:"}</span>{" "}
                                                                                {activeTargetAttackSequence.attacksToKill === null
                                                                                    ? activeTargetAttackSequence.attackCountLimitReached
                                                                                        ? "not defeated within one full Incarnon magazine"
                                                                                        : "not killable with the current direct-hit damage"
                                                                                    : `${fmt(activeTargetAttackSequence.attacksToKill, 0)} ${activeAttackEventLabel} · ${fmt(activeTargetAttackSequence.timeToKillSeconds ?? 0, 2)}s from first attack`}{" "}
                                                                                {activeTargetAttackSequence.comboMultiplierAtStart !== undefined && activeTargetAttackSequence.comboMultiplierAtKill !== undefined
                                                                                    ? `· heavy-attack combo ${fmt(activeTargetAttackSequence.comboMultiplierAtStart, 0)}× → ${fmt(activeTargetAttackSequence.comboMultiplierAtKill, 0)}× `
                                                                                    : ""}
                                                                                {activeMetrics?.modded.shatteringImpactBaseArmorPerHit
                                                                                    ? `· base Armor after Shattering Impact ${fmt(activeTargetAttackSequence.remainingArmorAfterBaseStrip, 0)} (before percentage strips) `
                                                                                    : ""}
                                                                                (mean damage per attack, ordered pool depletion, static target defenses; applies the selected enemy Shield Gate mode after Shields break, but excludes status ticks and shield regeneration{activeMetrics?.modded.attachedAttackDamageSequence ? " and the linked cloud sequence" : ""}{activeMetrics.modded.strainInfectionCritDamageBonus > 0 ? "; cyst timeline and uptime are not modeled" : ""}{activeMetrics.modded.dreadfulKillshotBonus > 0 ? "; Dreadful Killshot's current-Health snapshot is excluded" : ""}{activeMetrics.modded.criticalPrecisionCritChanceBonus > 0 ? "; Critical Precision snapshot is excluded" : ""}{activeMetrics.modded.unseenDreadCritDamageBonus > 0 ? "; Unseen Dread invisibility snapshot is excluded" : ""})
                                                                            </div>
                                                                        )}
                                                                        {activeTargetEncounter && (
                                                                            <div className="sm:col-span-2">
                                                                                <span className="text-[color:var(--wf-text-dim)]">Expected finite encounter:</span>{" "}
                                                                                {activeTargetEncounter.timeToKillSeconds === null
                                                                                    ? activeTargetEncounter.simulationAttackLimitReached
                                                                                        ? "simulation attack limit reached after " + fmt(activeTargetEncounter.evaluatedDurationSeconds, 1) + "s / " + fmt(activeTargetEncounter.attacks, 0) + " " + activeAttackEventLabel
                                                                                        : activeTargetEncounter.attackCountLimitReached
                                                                                        ? "not defeated within one full Incarnon magazine / " + fmt(activeTargetEncounter.attacks, 0) + " " + activeAttackEventLabel
                                                                                        : "not defeated within " + fmt(activeTargetEncounter.evaluatedDurationSeconds, 1) + "s / " + fmt(activeTargetEncounter.attacks, 0) + " " + activeAttackEventLabel
                                                                                    : fmt(activeTargetEncounter.timeToKillSeconds, 2) + "s · " + fmt(activeTargetEncounter.attacks, 0) + " " + activeAttackEventLabel}{" "}
                                                                                · {fmt(activeTargetEncounter.damagePerSecond)} damage/s · direct {fmt(activeTargetEncounter.directDamageByPool.health + activeTargetEncounter.directDamageByPool.shields + activeTargetEncounter.directDamageByPool.overguard)} + status {fmt(activeTargetEncounter.statusDamageByPool.health + activeTargetEncounter.statusDamageByPool.shields + activeTargetEncounter.statusDamageByPool.overguard)} damage{(encounterTargetMetrics?.modded.shatteringImpactBaseArmorPerHit ?? 0) > 0 ? ` · remaining base-stripped Armor ${fmt(activeTargetEncounter.remainingArmorAfterBaseStrip, 0)}` : ""}
                                                                                {activeTargetEncounter.poolHistoryFallbackUsed && (
                                                                                    <div className="text-amber-400">Pool histories exceeded the supported model or state budget. Later transitions use conditional average pools.</div>
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                        {activeTargetEncounter && activeTargetEncounter.blastCollateralEnemyCount > 0 && (
                                                                            <div className="sm:col-span-2">
                                                                                <span className="text-[color:var(--wf-text-dim)]">Blast radial collateral:</span>{" "}
                                                                                {fmt(activeTargetEncounter.blastCollateralDamageByPool.health + activeTargetEncounter.blastCollateralDamageByPool.shields + activeTargetEncounter.blastCollateralDamageByPool.overguard)} aggregate damage across {activeTargetEncounter.blastCollateralEnemyCount} configured nearby target{activeTargetEncounter.blastCollateralEnemyCount === 1 ? "" : "s"}. This is reported separately and does not change the primary target's TTK.
                                                                            </div>
                                                                        )}
                                                                        {activeTargetEncounter && activeTargetEncounter.electricGasCollateralEnemyCount > 0 && (
                                                                            <div className="sm:col-span-2">
                                                                                <span className="text-[color:var(--wf-text-dim)]">Electricity/Gas collateral:</span>{" "}
                                                                                {fmt(activeTargetEncounter.electricGasCollateralDamageByPool.health + activeTargetEncounter.electricGasCollateralDamageByPool.shields + activeTargetEncounter.electricGasCollateralDamageByPool.overguard)} aggregate scheduled tick damage across {activeTargetEncounter.electricGasCollateralEnemyCount} configured nearby target{activeTargetEncounter.electricGasCollateralEnemyCount === 1 ? "" : "s"}. Gas ticks continue after the primary target dies; collateral does not change its TTK.
                                                                            </div>
                                                                        )}
                                                                        {activeTargetEncounter && (
                                                                            <div className="sm:col-span-2"><span className="text-[color:var(--wf-text-dim)]">Expected status applications in encounter:</span> {activeEncounterStatusSummary}</div>
                                                                        )}
                                                                        {activeBuildHasTennokai && tennokaiTimeline && (
                                                                            <div className="sm:col-span-2 rounded-md border border-violet-900/50 bg-violet-950/10 p-2">
                                                                                <span className="text-violet-300">Manual Tennokai event timeline:</span>{" "}
                                                                                {tennokaiTimeline.supported ? (
                                                                                    <>
                                                                                        <p className="mt-1">
                                                                                            {tennokaiRegularHitsBetweenHeavy} Normal Attack hit(s) before each {activeCalcWeapon?.attacks.find((attack) => attack.name === "Heavy Attack") ? "Heavy Attack" : "Heavy Slam"} · {tennokaiBlockedHitsBetweenHeavy} successful block(s) per cycle · {fmt(tennokaiTimeline.expectedTennokaiHeavyAttackShare * 100, 1)}% expected Tennokai rate · {fmt(tennokaiTimeline.expectedDamagePerSecondBeforeTargetDefenses)} pre-defense direct + Bleed DPS · {fmt(tennokaiTimeline.expectedDamagePerSecondAfterTargetDefenses ?? 0)} applied target DPS.
                                                                                        </p>
                                                                                        <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text)]">
                                                                                            {fmt(tennokaiTimeline.expectedSlashApplications, 2)} expected Slash applications · {fmt(tennokaiTimeline.expectedBleedTicks, 2)} expected Bleed ticks · {fmt(tennokaiTimeline.expectedBleedDamageAfterTargetDefenses)} Bleed damage applied
                                                                                            {activeBuildEffects.some((effect) => (effect?.relentlessCombinationSlashComboChance ?? 0) > 0)
                                                                                                ? ` · ${fmt(tennokaiTimeline.expectedRelentlessComboPoints, 2)} expected Relentless combo points (${fmt(tennokaiTimeline.expectedRelentlessComboPointsFromSlashApplications, 2)} from applications + ${fmt(tennokaiTimeline.expectedRelentlessComboPointsFromBleedTicks, 2)} from Bleed ticks)`
                                                                                                : ""}
                                                                                            {` · ${tennokaiTimeline.expectedBleedTickTargetKills} target(s) killed by Bleed ticks · ${tennokaiTimeline.events.length} attack events over ${fmt(tennokaiTimeline.evaluationDurationSeconds, 1)}s, including the Bleed tail`}
                                                                                            {activeBuildEffects.some((effect) => (effect?.tennokaiChainedDamageBonus ?? 0) > 0)
                                                                                                ? ` · ${fmt(tennokaiTimeline.events.reduce((total, event) => total + event.activeOpportunityProbability * event.tennokaiTargetKillProbability, 0), 2)} expected Truth's Flame kill chains`
                                                                                                : ""}
                                                                                        </p>
                                                                                        {tennokaiTimeline.notes.length > 0 && (
                                                                                            <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wf-text-muted)]">{tennokaiTimeline.notes.join(" ")}</p>
                                                                                        )}
                                                                                    </>
                                                                                ) : tennokaiTimeline.limitation}
                                                                            </div>
                                                                        )}
                                                                        <div><span className="text-[color:var(--wf-text-dim)]">{activeMetrics.modded.attachedAttackDamageSequence ? "Direct attack burst / sustained:" : "Burst / sustained:"}</span> {activeAttackDpsUnavailable ? "Unavailable" : `${fmt(activeMetrics.burstDPS)} / ${activeSustainedDpsUnavailable ? "Unavailable" : fmt(finiteMetrics?.sustainedDPS ?? activeMetrics.sustainedDPS)} DPS before target pools`}</div>
                                                                        <div><span className="text-[color:var(--wf-text-dim)]">DoT:</span> {activeSustainedDpsUnavailable
                                                                            ? activeOverpressuredRoundsSelected && activeCalcWeapon?.selectedAttackName === "Buckshot"
                                                                                ? "Unavailable: kill and attack history not modeled"
                                                                                : activeSentientIncisionUnsupportedTarget
                                                                                    ? "Unavailable: Sentient Incision needs a supported target faction or active Overguard"
                                                                                : activeSentientIncisionOverguardTimelineLimit
                                                                                    ? "Unavailable: adaptive element changes when Overguard breaks"
                                                                                : "Unavailable for this attack model"
                                                                            : `${fmt(finiteMetrics?.modded.dotDps ?? activeMetrics.modded.dotDps)} DPS steady-state estimate`}</div>
                                                                        <div className="sm:col-span-2"><span className="text-[color:var(--wf-text-dim)]">Proc mix after immunity:</span> {activeProcMixLabel}</div>
                                                                        {activeSentientIncisionSelected && (
                                                                            <div className="sm:col-span-2">
                                                                                <span className="text-[color:var(--wf-text-dim)]">Sentient Incision:</span>{" "}
                                                                                {activeCalcWeapon?.selectedAttackUsesSlamDamageBonus === true
                                                                                    ? "Slam attacks receive no augment bonus."
                                                                                    : activeSentientIncisionUnsupportedTarget
                                                                                        ? "Burst scoring is unavailable until a supported target faction or active Overguard is selected."
                                                                                        : activeMetrics?.modded.sentientIncisionDamageType
                                                                                            ? `+${fmt(activeMetrics.modded.sentientIncisionDamageBonus * 100, 0)}% isolated ${activeMetrics.modded.sentientIncisionDamageType[0].toUpperCase()}${activeMetrics.modded.sentientIncisionDamageType.slice(1)} damage; it is added after elemental combination and does not scale the matching Status Effect DoT seed.${activeSentientIncisionOverguardTimelineLimit ? " The initial Overguard snapshot uses Corrosive, but the element changes when Overguard breaks, so sustained and finite scoring are unavailable." : ""}`
                                                                                            : "The adaptive damage type is not active for this weapon context."}
                                                                            </div>
                                                                        )}
                                                                    </>
                                                                )}
                                                                <div className="sm:col-span-2"><span className="text-[color:var(--wf-text-dim)]">Modeled pools:</span> Health {fmt(activeTargetAssumptions.health, 0)} ({fmt(activeTargetAssumptions.healthShare * 100, 1)}%) · Shields {fmt(activeTargetAssumptions.shields, 0)} ({fmt(activeTargetAssumptions.shieldShare * 100, 1)}%) · Overguard {fmt(activeTargetAssumptions.overguard, 0)} ({fmt(activeTargetAssumptions.overguardShare * 100, 1)}%) · Armor {fmt(activeTargetAssumptions.armor, 0)} · Total {fmt(activeTargetAssumptions.effectiveHealth, 0)}</div>
                                                                <div className="sm:col-span-2"><span className="text-[color:var(--wf-text-dim)]">Status immunities:</span> {activeTargetAssumptions.statusImmuneTypes.map((type) => `${type[0].toUpperCase()}${type.slice(1)}`).join(", ") || "None"} · Stack caps {Object.entries(activeTargetAssumptions.statusStackCaps).map(([type, cap]) => `${type} ${cap}`).join(", ") || "standard"} · Toxin shield bypass {activeTargetAssumptions.toxinBypassesShields ? "enabled" : "disabled"} · {activeTargetAssumptions.grouped ? "grouped target estimate" : "single target estimate"}{activeTargetAssumptions.crowdControlImmune ? " · CC immune" : ""}</div>
                                                            </div>
                                                            <p className="text-[10px] text-[color:var(--wf-text-dim)]">The selected-state one-hit estimate uses minimum attack-ramp damage when the selected weapon has a ramp. The direct-hit sequence starts cold and advances its ramp per attack; for selected heavy attacks it also applies combo consumption, supported Heavy Attack Efficiency, and 40 points/s Initial Combo recovery. It does not model attack-generated combo, Tennokai, stance sequences, or heavy-attack wind-up. The finite encounter keeps the starting combo tier, starts with no weapon-generated status stacks, and advances supported timed damage stacks such as Overwhelming Attrition as qualifying attack groups occur. It processes expected attacks and scheduled DoT ticks in event order, updating Heat/Corrosive armor strip, Viral/Magnetic/Cold/Puncture/Tau state and proc eligibility as target pools deplete. Condition Overload uses weapon statuses active before each hit plus the user-entered external-status count. Fractional proc applications remain mean-field estimates; the selected 0.1 s enemy Shield Gate applies to direct hits while status ticks ignore it, and shield regeneration, attenuation, projectile travel, neighbor status histories, chain geometry, Gas radius growth, and melee stance hit timing remain unsupported.</p>
                                                        </div>
                                                        {displayedReasoning ? (
                                                            <>
                                                                <div className="rounded-lg border border-sky-900/50 bg-sky-950/20 px-3 py-2.5 space-y-1">
                                                                    <div className="text-[10px] uppercase tracking-wide text-sky-300">Why this build won in the selected model</div>
                                                                    <p className="text-[11px] text-[color:var(--wf-text)]">{displayedReasoning.summary}</p>
                                                                    <p className="text-[10px] text-[color:var(--wf-text-muted)]">{displayedReasoning.winningEdge}</p>
                                                                    <p className="text-[10px] text-[color:var(--wf-text-dim)]">{displayedReasoning.comparisonNote}</p>
                                                                </div>
                                                                {displayedReasoning.buildHighlights.length > 0 && (
                                                                    <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5">
                                                                        <div className="mb-1 text-[10px] uppercase tracking-wide text-[color:var(--wf-text-muted)]">Calculated build details</div>
                                                                        <ul className="space-y-1 text-[10px] text-[color:var(--wf-text)]">
                                                                            {displayedReasoning.buildHighlights.map((highlight, index) => (
                                                                                <li key={index}>{highlight}</li>
                                                                            ))}
                                                                        </ul>
                                                                    </div>
                                                                )}
                                                                {displayedReasoning.arcaneStep && (
                                                                    <div className="rounded-lg bg-violet-950/20 border border-violet-900/40 px-3 py-2">
                                                                        <div className="flex items-center justify-between gap-2">
                                                                            <span className="text-xs font-semibold text-violet-200">Arcane · {displayedReasoning.arcaneStep.name}</span>
                                                                            <span className={`text-[10px] font-mono shrink-0 ${displayedReasoning.arcaneStep.delta >= 0 ? "text-green-400" : "text-rose-400"}`}>
                                                                                {displayedReasoning.arcaneStep.pctGain === null
                                                                                    ? "N/A"
                                                                                    : `${displayedReasoning.arcaneStep.delta >= 0 ? "+" : ""}${displayedReasoning.arcaneStep.pctGain.toFixed(1)}%`}
                                                                            </span>
                                                                        </div>
                                                                        <p className="mt-1 text-[10px] text-[color:var(--wf-text-dim)]">{displayedReasoning.arcaneStep.why} This is a separate leave-one-out score change; it overlaps with mod synergies.</p>
                                                                    </div>
                                                                )}
                                                                <div className="space-y-1.5">
                                                                    {displayedReasoning.steps.map((step, i) => (
                                                                        <div key={i} className="rounded-lg bg-[color:var(--wf-surface-1)] border border-[color:var(--wf-border-subtle)] px-3 py-2">
                                                                            <div className="flex items-center justify-between gap-2">
                                                                                <span className="text-xs font-semibold text-[color:var(--wf-text)]">{step.modName}</span>
                                                                                <span className={`text-[10px] font-mono shrink-0 ${step.delta >= 0 ? "text-green-400" : "text-rose-400"}`}>
                                                                                    {step.requiredForObjective
                                                                                        ? "Required"
                                                                                        : step.pctGain === null
                                                                                            ? "N/A"
                                                                                            : `${step.delta >= 0 ? "+" : ""}${step.pctGain.toFixed(1)}%`}
                                                                                </span>
                                                                            </div>
                                                                            <p className="mt-1 text-[10px] text-[color:var(--wf-text-dim)]">{step.why}</p>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </>
                                                        ) : reasoning ? (
                                                            <div className="rounded-lg border border-amber-800/50 bg-amber-950/20 px-3 py-3 text-[11px] text-amber-200/80">
                                                                Planner assumptions changed since this build was optimized. Run the optimizer again to refresh its score and explanation.
                                                            </div>
                                                        ) : (
                                                            <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-3 text-[11px] text-[color:var(--wf-text-dim)]">
                                                                Run the optimizer to generate or refresh build reasoning for the current settings.
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
    );
}

export interface ModBuilderAdvancedAnalysisProps {
    weapon: WeaponEntry | null;
    allSlotsForCap: (ModEntry | null)[];
    allRanksForCap: number[];
    includeArcaneStats: boolean;
    arcane1: ArcaneEntry | null;
    arcane1Rank: number;
    warframeArmor: number | undefined;
    arcaneEnergyContext: { warframeMaxEnergy?: number; warframeEnergyPercent?: number };
    conditionalState: ConditionalState;
    targetProfileOverride: TargetProfileOverride | undefined;
    factionOn: boolean;
    faction: string;
    activeNonSentientAttackDpsUnavailable: boolean;
    activeNonSentientSustainedDpsUnavailable: boolean;
    activeFluxOverdriveMaximumOscillatingStatusChancePercent: number;
    fluxOverdriveOscillatingStatusChancePercent: number;
    activeAttackDpsUnavailable: boolean;
    activeMetrics: ReturnType<typeof calculateBuild> | null;
    selectedAttackIdx: number;
    setSelectedAttackIdx: (index: number) => void;
    activeTargetAssumptions: ReturnType<typeof getTargetProfileAssumptions>;
    activeSentientIncisionSelected: boolean;
}

export function ModBuilderAdvancedAnalysisSection({
    weapon,
    allSlotsForCap,
    allRanksForCap,
    includeArcaneStats,
    arcane1,
    arcane1Rank,
    warframeArmor,
    arcaneEnergyContext,
    conditionalState,
    targetProfileOverride,
    factionOn,
    faction,
    activeTargetAssumptions,
    activeSentientIncisionSelected,
    activeNonSentientAttackDpsUnavailable,
    activeNonSentientSustainedDpsUnavailable,
    activeFluxOverdriveMaximumOscillatingStatusChancePercent,
    fluxOverdriveOscillatingStatusChancePercent,
    activeAttackDpsUnavailable,
    activeMetrics,
    selectedAttackIdx,
    setSelectedAttackIdx,
}: ModBuilderAdvancedAnalysisProps) {
    return (
                            <div>
                                <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] p-4">
                                    <div className="text-sm font-semibold mb-3">Advanced Analysis</div>
                                    {(() => {
                                if (!weapon) return null;

                                // Build the full mod effects list (slots + exilus + arcane)
                                const buildEffects = allSlotsForCap.map((mod, i) => {
                                    if (!mod) return null;
                                    const r = allRanksForCap[i] ?? mod.fusionLimit;
                                    return mod.effectsByRank[r] ?? mod.effect;
                                });
                                const buildEffectSourceLabels = allSlotsForCap.map((mod, i) => {
                                    if (!mod) return `slot ${i + 1}`;
                                    if (i < SLOT_COUNT) return `${getBuilderDisplayModName(mod)} (slot ${i + 1})`;
                                    return `${getBuilderDisplayModName(mod)} (exilus)`;
                                });
                                if (includeArcaneStats && arcane1) {
                                    const ae = getArcaneEffectAtRank(arcane1, arcane1Rank, warframeArmor, true, arcaneEnergyContext);
                                    if (ae) buildEffects.push({
                                        ...emptyEffect(),
                                        ...ae,
                                        conditionalEffects: [...(ae.conditionalEffects ?? [])],
                                    });
                                    buildEffectSourceLabels.push(`${arcane1.name} (arcane)`);
                                }

                                // Helper: compute metrics for any attack (or base weapon)
                                const calcForAttack = (atkIdx: number) => {
                                    const attackWeapon = makeSelectedAttackWeapon(weapon, atkIdx);
                                    const options = {
                                        conditionalState,
                                        isEximusTarget: targetProfileOverride?.isEximusTarget,
                                        targetHasOverguard: getTargetProfileAssumptions(factionOn ? faction : "", targetProfileOverride).overguard > 0,
                                        statusImmuneTypes: targetProfileOverride?.statusImmuneTypes,
                                        statusStackCaps: targetProfileOverride?.statusStackCaps,
                                        hitLocation: getTargetHitLocationProfile(factionOn ? faction : "", targetProfileOverride),
                                    };
                                    const burst = calculateBuild(attackWeapon, buildEffects, factionOn ? faction : "", options);
                                    const finite = hasBurstOnlyConditionalAssumption(conditionalState)
                                        ? calculateBuild(attackWeapon, buildEffects, factionOn ? faction : "", {
                                            ...options,
                                            conditionalState: withoutBurstOnlyConditionalAssumptions(conditionalState) ?? conditionalState,
                                        })
                                        : burst;
                                    return { attackWeapon, burst, finite };
                                };
                                // Damage type rows for a given damage object
                                const dmgRows = (d: Record<string, number>) => [
                                    { k: "impact",      l: "Impact",   v: d.impact },
                                    { k: "puncture",    l: "Punct",    v: d.puncture },
                                    { k: "slash",       l: "Slash",    v: d.slash },
                                    { k: "heat",        l: "Heat",     v: d.heat },
                                    { k: "cold",        l: "Cold",     v: d.cold },
                                    { k: "electricity", l: "Elec",     v: d.electricity },
                                    { k: "toxin",       l: "Toxin",    v: d.toxin },
                                    { k: "blast",       l: "Blast",    v: d.blast },
                                    { k: "radiation",   l: "Rad",      v: d.radiation },
                                    { k: "gas",         l: "Gas",      v: d.gas },
                                    { k: "magnetic",    l: "Mag",      v: d.magnetic },
                                    { k: "viral",       l: "Viral",    v: d.viral },
                                    { k: "corrosive",   l: "Corr",     v: d.corrosive },
                                    { k: "void",        l: "Void",     v: d.void },
                                    { k: "tau",         l: "Tau",      v: d.tau },
                                    { k: "true",        l: "True",     v: d.true },
                                ].filter(e => e.v > 0);

                                // Render stats for a single attack
                                const renderAttackStats = (atkIdx: number, label?: string) => {
                                    const { attackWeapon, burst: result, finite: finiteResult } = calcForAttack(atkIdx);
                                    const stats  = result.modded;
                                    const finiteStats = finiteResult.modded;
                                    const atk    = weapon.attacks[atkIdx];
                                    const attackSentientIncisionUnsupportedTarget = Boolean(
                                        activeSentientIncisionSelected && attackWeapon.selectedAttackUsesSlamDamageBonus !== true &&
                                        !getSentientIncisionDamageType(factionOn ? faction : "", activeTargetAssumptions.overguard > 0),
                                    );
                                    const attackSentientIncisionOverguardTimelineLimit = Boolean(
                                        activeSentientIncisionSelected && attackWeapon.selectedAttackUsesSlamDamageBonus !== true &&
                                        activeTargetAssumptions.overguard > 0,
                                    );
                                    const attackDpsUnavailable = activeNonSentientAttackDpsUnavailable || attackSentientIncisionUnsupportedTarget;
                                    const attackSustainedDpsUnavailable = activeNonSentientSustainedDpsUnavailable ||
                                        attackSentientIncisionUnsupportedTarget || attackSentientIncisionOverguardTimelineLimit;
                                    const damageUnit = actionUnitLabel(weapon.category);
                                    const damageUnitLabel = damageUnit[0].toUpperCase() + damageUnit.slice(1);
                                    const avgDamageLabel = averageDamageLabel(weapon.category);
                                    const rateLabel = actionRateLabel(weapon.category);
                                    const dmgSrc = stats.rawDamageBreakdown;
                                    const procChanceRows = dmgRows(stats.procChanceByType as Record<string, number>);
                                    const procRateRows = dmgRows(stats.procRatePerSecondByType as Record<string, number>);
                                    const stackRows = dmgRows(stats.expectedStacksByType as Record<string, number>);
                                    const dotShotRows = dmgRows(finiteStats.dotDamagePerShotByType as Record<string, number>);
                                    const dotDpsRows = dmgRows(finiteStats.dotDpsByType as Record<string, number>);
                                    const extraProcRows = dmgRows(stats.extraProcsPerShot as Record<string, number>);
                                    const forcedProcRows = dmgRows(stats.forcedProcsPerShot as Record<string, number>);
                                    const forcedProcCounts = new Map(forcedProcRows.map((row) => [row.k, row.v]));
                                    const bonusProcRows = extraProcRows
                                        .map((row) => ({ ...row, v: Math.max(0, row.v - (forcedProcCounts.get(row.k) ?? 0)) }))
                                        .filter((row) => row.v > 0);
                                    const allMetricBadges = [
                                        { label: "Direct Damage", value: fmt(stats.totalDamage), sub: "post-quantization", tooltip: "Final direct damage after damage construction and Warframe's damage quantization step, before crit and multishot." },
                                        { label: "Arsenal Total", value: fmt(stats.arsenalDamage), sub: `per ${damageUnit}, no crit`, tooltip: `Unquantized Arsenal Total Damage after multishot for one ${damageUnit}, before crit weighting. Target modifiers and mission rounding are not included.` },
                                        { label: avgDamageLabel, value: fmt(stats.averageShotDamage), sub: "crit-weighted", tooltip: `Expected damage per ${damageUnit} after weighting in crit chance and crit multiplier.` },
                                        ...(stats.energyChannelNextHitBonusDamage > 0
                                            ? [{
                                                label: "Energy Channel next hit",
                                                value: `+${fmt(stats.energyChannelNextHitBonusDamage)}`,
                                                sub: "raw bonus after crit",
                                                tooltip: `One assumed next direct melee hit receives +${fmt(stats.energyChannelNextHitBonusDamage)} raw bonus damage after crit weighting. The Wiki says Elemental Mods amplify this bonus, but the estimate does not apply elemental scaling or target-pool mitigation because no damage type is assigned. It is not included in repeated-hit DPS, finite TTK, 5-second DPS, multi-hit/area rows, or Auto Optimize.`,
                                            }]
                                            : []),
                                        ...(stats.avengingTruthStoredDamage > 0
                                            ? [{
                                                label: "Avenging Truth next Heavy Attack",
                                                value: `+${fmt(stats.avengingTruthStoredDamage)}`,
                                                sub: "raw stored bonus",
                                                tooltip: `Avenging Truth assumes ${fmt(stats.avengingTruthIncomingDamageBlocked, 0)} incoming damage was blocked and stores ${fmt(stats.avengingTruthStoredDamage)} at the selected rank. The Wiki says this is added after base-damage mods, before elemental bonuses, and multiplied by combo. Its damage type and target-pool behavior are not applied here, so this separate raw value is excluded from target scoring, finite TTK, 5-second DPS, and Auto Optimize.`,
                                            }]
                                            : []),
                                        ...(stats.firstShotMagazineDamageBonus > 0
                                            ? [{ label: "First shot", value: fmt(stats.averageShotDamage * stats.firstShotMagazineDamageMultiplier), sub: "after reload", tooltip: `Expected direct damage for the first ammo-consuming shot in a fresh magazine, including first-shot Chamber mods and crit weighting. Later shots use the ordinary per-${damageUnit} damage above.` }]
                                            : []),
                                        ...(stats.lastShotMagazineRequestedDamageBonus > 0
                                            ? [{
                                                label: "Final shot",
                                                value: stats.lastShotMagazineInactiveReason
                                                    ? "Inactive"
                                                    : fmt(stats.averageShotDamage * stats.lastShotMagazineDamageMultiplier),
                                                sub: stats.lastShotMagazineInactiveReason
                                                    ? "Synth Charge requirement"
                                                    : "one hit in a fresh magazine",
                                                tooltip: stats.lastShotMagazineInactiveReason
                                                    ? `Synth Charge is inactive because ${describeLastShotMagazineInactiveReason(stats.lastShotMagazineInactiveReason)}.`
                                                    : `Synth Charge adds its bonus to one hit on the final ammo-consuming attack. This value spreads that hit's bonus across the expected projectiles for the attack.`,
                                            }]
                                            : []),
                                        { label: "Burst DPS", value: fmt(result.burstDPS), sub: "fresh magazine", tooltip: `Damage per second while attacking through a fresh magazine without reload downtime. Verified attack ramps are averaged across that magazine.${stats.fluxOverdriveOscillatingStatusChanceBonus > 0 ? ` Flux Overdrive uses the saved +${fmt(stats.fluxOverdriveOscillatingStatusChanceBonus * 100, 1)}% oscillating Status Chance snapshot for this Burst; its fixed additive rank bonus also applies.` : ""}${stats.strainInfectionCritDamageBonus > 0 ? ` Strain Infection assumes ${stats.strainInfectionCystsAtImpact}/8 active cysts at impact and keeps that count static within this Burst calculation; cyst timing and average uptime are not modeled.` : ""}${stats.strainFeverDamageBonus > 0 ? ` Strain Fever assumes ${stats.strainInfectionCystsAtImpact}/8 active cysts at impact and adds +${fmt(stats.strainFeverDamageBonus * 100, 0)}% additive Damage; growth and uptime are not modeled.` : ""}${stats.dreadfulKillshotBonus > 0 ? ` Dreadful Killshot assumes ${fmt(stats.dreadfulKillshotCurrentHealth)} current Warframe Health, held static for this Burst calculation.` : ""}${stats.criticalMutationBonus > 0 ? ` Critical Mutation assumes ${stats.criticalMutationPriorKills} prior kills and holds its Critical Chance/Damage bonus static for this Burst calculation; stack changes are not simulated.` : ""}` },
                                        { label: "Sustained DPS", value: fmt(finiteResult.sustainedDPS), sub: stats.infiniteAmmoActive ? "Gale Force maintained" : "with reload", tooltip: `${stats.infiniteAmmoActive ? "Damage per second assumes Gale Force stays active, so no reload downtime or recurring first-shot Chamber bonus is applied." : "Damage per second including reload downtime and the stable attack-ramp level across repeated magazines when applicable."}${activeFluxOverdriveMaximumOscillatingStatusChancePercent > 0 ? ` Flux Overdrive's fixed additive rank bonus remains scored, while the saved oscillating snapshot (${fmt(fluxOverdriveOscillatingStatusChancePercent, 1)}%) is excluded because the firing timeline and average are not modeled.` : ""}${stats.strainInfectionCritDamageBonus > 0 ? " Strain Infection cysts are excluded because their timing and uptime are not modeled." : ""}${stats.strainFeverDamageBonus > 0 ? " Strain Fever active-cyst Damage snapshot is excluded because growth and uptime are not modeled." : ""}${stats.dreadfulKillshotBonus > 0 ? " Dreadful Killshot's current-Health snapshot is excluded from sustained scoring." : ""}` },
                                        { label: `DoT / ${damageUnitLabel}`, value: fmt(finiteStats.dotDamagePerShot), sub: "full-life estimate", tooltip: `Expected status damage-over-time contributed by one ${damageUnit} if the target survives for every proc's full duration. This is not damage delivered before a target dies.` },
                                        { label: "DoT DPS", value: fmt(finiteStats.dotDps), sub: "steady-state estimate", tooltip: "Estimated DoT damage per second against a target that survives long enough for status stacks to reach steady state. Ramp-enabled attacks assume fully warmed damage for this long-run estimate; the expected encounter scales each proc seed by its attack-time ramp." },
                                        ...(stats.nightwatchNapalm ? [
                                            { label: "Napalm direct DPS", value: fmt(stats.nightwatchNapalm.directDamagePerSecond), sub: "six full blaze ticks", tooltip: "Pre-defense direct Heat tick DPS from six 150-base-damage ticks per projectile. Scales with base damage and Kuva Ogris valence, never crits, and assumes this target remains inside the blaze for all ticks." },
                                            { label: "Napalm Heat DoT DPS", value: fmt(stats.nightwatchNapalm.heatStatusDamagePerSecond), sub: "steady-state estimate", tooltip: "Steady-state Heat status damage from the fixed 68% proc chance on each Napalm tick, using the Napalm Heat proc's three-second duration and the current Heat, Status Damage, and faction modifiers. It excludes unrelated on-tick extra-hit effects." },
                                        ] : []),
                                        {
                                            label: "Crit Chance",
                                            value: fmt(stats.critChance * 100, 1) + "%",
                                            highlight: stats.critChance >= 1,
                                            sub: stats.critChance > 1 ? (stats.critChance >= 2 ? "orange guaranteed" : "yellow guaranteed") : undefined,
                                            tooltip:
                                                stats.critChance >= 2
                                                    ? `Guaranteed orange crits. ${fmt((stats.critChance - Math.floor(stats.critChance)) * 100, 0)}% chance for red crit per ${damageUnit}.`
                                                    : stats.critChance >= 1
                                                        ? `Guaranteed yellow crits. ${fmt((stats.critChance - 1) * 100, 0)}% chance for orange crit per ${damageUnit}.`
                                                        : undefined,
                                        },
                                        { label: "Crit Multiplier", value: stats.critMultiplier.toFixed(2) + "x", sub: "yellow crit", tooltip: "Damage multiplier applied when a standard yellow crit occurs." },
                                        { label: "Avg Crit Tier", value: stats.averageCritTier.toFixed(2) + "x", sub: "expected crit level", tooltip: `Expected crit level per hit; combo-scaled bonuses such as Gladiator are included in Critical Chance, and Vigilante adds ${fmt(stats.vigilanteCritTierEnhancementChance * 100, 1)}% chance to add one tier to a landed Primary crit. 0.55x means 0.55 expected tiers per hit.` },
                                        {
                                            label: "Status Chance",
                                            value: fmt(stats.statusChance * 100, 1) + "%",
                                            tooltip: `Chance per pellet/projectile to trigger a status effect. Over 100% = multiple procs per ${damageUnit}.`,
                                        },
                                        {
                                            label: stats.pelletHitEstimate ? "Expected pellet hits" : "Multishot",
                                            value: stats.pelletHitEstimate ? stats.multishot.toFixed(2) : stats.multishot.toFixed(2) + "x",
                                            tooltip: stats.pelletHitEstimate
                                                ? `Experimental centered-target estimate: ${fmt(stats.pelletHitEstimate.nominalExpectedHits, 2)} expected hits from ${fmt(stats.pelletHitEstimate.pelletsFired, 2)} fired pellets at ${fmt(stats.pelletHitEstimate.attackDistanceMeters, 2)}m against a ${fmt(stats.pelletHitEstimate.targetRadiusMeters, 2)}m radius. Spread-endpoint range: ${fmt(stats.pelletHitEstimate.minimumExpectedHits, 2)}–${fmt(stats.pelletHitEstimate.maximumExpectedHits, 2)}. The value shown drives the manual single-target damage/status estimate.`
                                                : usesHitTerminology(weapon.category) ? "Additional hit instances created by the attack. Each hit rolls status independently." : "Projectiles per trigger pull. Each pellet rolls status independently.",
                                        },
                                        {
                                            label: rateLabel,
                                            value: stats.fireRate.toFixed(3) + "/s",
                                            tooltip: stats.chargeTimeSeconds !== null
                                                ? `Charge time = ${stats.ammoCostPerShot.toFixed(2)} ammo ÷ ${(weapon.selectedAttackChargeAmmoPerSecond ?? 0).toFixed(2)} ammo/s = ${stats.chargeTimeSeconds.toFixed(3)}s. Effective rate is capped by both this fixed charge time and the weapon's fire-rate cadence; fire-rate mods do not change the ammo charge rate. Finite encounters assume the attack starts uncharged, so its first event follows this charge.`
                                                : weapon.weaponType.trim().toLowerCase() === "bow"
                                                    ? `Bow repeating rate uses 1 ÷ (modded charge time + modded reload time); an uncharged shot uses zero charge time. Fire-rate mods speed the charge and reload-speed mods shorten the post-shot delay. Charged-shot Burst DPS excludes that post-shot reload. Finite encounters assume an uncharged start and delay the first event by ${stats.initialAttackDelaySeconds.toFixed(3)}s.`
                                                    : atk?.chargeTime != null
                                                    ? `Effective rate = 1 / (${atk.chargeTime.toFixed(2)}s charge + ${(1 / weapon.fireRate).toFixed(2)}s delay). ${weapon.selectedAttackChargeTimeAffectedByFireRate === false ? "Fire Rate mods do not change this charge time." : "Fire Rate mods also speed up charge time."} Finite encounters assume an uncharged start and delay the first event by ${stats.initialAttackDelaySeconds.toFixed(3)}s.`
                                                : usesHitTerminology(weapon.category) ? "Attacks per second." : "Shots per second.",
                                        },
                                        { label: "Magazine", value: displayMagazineValue(weapon, stats.magazineSize), tooltip: usesHitTerminology(weapon.category) ? "Melee weapons do not use magazines, so this stays at the weapon's effective default value." : "Rounds available before reloading." },
                                        ...(!usesHitTerminology(weapon.category) && !weapon.isExalted ? [{ label: "Ammo Efficiency", value: fmt(stats.ammoEfficiencyBonus * 100, 1) + "%", tooltip: "Ordinary additive ammo-efficiency bonuses, capped at 75%. Fractional ammo is accumulated between shots; transformed Incarnon attacks ignore ammo efficiency. Perigale's Gale Force is modeled separately as infinite ammo when assumed maintained." }] : []),
                                        ...(weapon.hasGaleForceAmmoPassive ? [{
                                            label: "Gale Force",
                                            value: stats.infiniteAmmoActive ? "Active" : "Inactive",
                                            sub: stats.infiniteAmmoActive ? "infinite ammo assumed" : "scenario assumption",
                                            tooltip: "Gale Force's headshot/kill trigger and 4-second refresh timing are not simulated. Fully stacked or Custom with at least one maintained stack assumes it stays active; then reloads and first-shot Chamber bonuses are disabled.",
                                        }] : []),
                                        {
                                            label: weapon.weaponType.trim().toLowerCase() === "bow" ? "Shots / Cycle" : "Shots / Mag",
                                            value: stats.infiniteAmmoActive && stats.ammoGateSatisfied ? "∞" : fmt(stats.shotsPerMag, 2),
                                            sub: stats.infiniteAmmoActive && stats.ammoGateSatisfied ? "while Gale Force is maintained" : weapon.weaponType.trim().toLowerCase() === "bow" ? "per arrow cycle" : "before reload",
                                            tooltip: weapon.weaponType.trim().toLowerCase() === "bow"
                                                ? "Bow attacks fire one arrow per charge/reload cycle. The repeating bow rate already includes this cycle, so it is not counted again as magazine downtime."
                                                : stats.infiniteAmmoActive && stats.ammoGateSatisfied
                                                    ? "Gale Force is assumed maintained, so ammo does not run out and no reload occurs."
                                                : weapon.selectedAttackAutoSpoolShotSequence
                                                    ? `Fully-spooled attack count at constant Wiki-listed ammo cost. The finite encounter starts from rest and estimates ${fmt(stats.finiteShotsPerMag, 0)} attacks as pellets and ammo cost spool up; its intermediate ammo costs use a documented model inference.`
                                                : weapon.selectedAttackAmmoGate
                                                    ? `This attack requires ${fmt(weapon.selectedAttackAmmoGate.minimumMagazineAmmoToFire, 0)} rounds loaded at trigger time. ${stats.ammoGateSatisfied ? `${fmt(stats.shotsPerMag, 0)} releases fit before the magazine drops below that threshold.` : "The current magazine is below the trigger threshold, so no release is available."} Ammo efficiency affects ammo spent per release; the Wiki does not say whether it also lowers this threshold.`
                                                : usesHitTerminology(weapon.category)
                                                    ? "Effective attack count before any reload-like interruption. For melee this is mostly a placeholder value."
                                                    : "Number of trigger pulls available before reloading.",
                                        },
                                        { label: "Reload", value: stats.infiniteAmmoActive ? "None" : stats.reloadTime.toFixed(2) + "s", tooltip: stats.infiniteAmmoActive ? "No reload occurs while Gale Force's infinite-ammo buff is assumed maintained." : usesHitTerminology(weapon.category) ? "Melee weapons do not reload, so this should normally remain at 0." : "Time needed to refill the magazine." },
                                        {
                                            label: `Avg Procs/${damageUnitLabel}`,
                                            value: fmt(stats.averageProcsPerShot, 2),
                                            tooltip: `Expected status applications per ${damageUnit}. Base ordinary rolls are Multishot × Status Chance; active Tau vulnerability increases other status effects, and forced/status-triggered applications are added separately.`,
                                        },
                                        ...(atk?.uniqueStatusProcs?.length ? [{
                                            label: "Unique Status",
                                            value: atk.uniqueStatusProcs.join(", "),
                                            sub: "Galvanized / CO count",
                                            tooltip: "This guaranteed non-damage status adds one unique type for Galvanized direct-damage and Condition Overload effects. The finite encounter applies it after the first hit; special enemy immunity exceptions are not modeled.",
                                        }] : []),
                                    ].map((item) => {
                                        const sustainedMetric = /Sustained DPS|DoT DPS/i.test(item.label);
                                        const unavailable = (attackDpsUnavailable && /DPS/i.test(item.label)) ||
                                            (attackSustainedDpsUnavailable && sustainedMetric);
                                        if (!unavailable) return item;
                                        const timelineLimited = attackSentientIncisionOverguardTimelineLimit && sustainedMetric;
                                        return {
                                            ...item,
                                            value: "Unavailable",
                                            sub: timelineLimited ? "adaptive element changes after Overguard breaks" : "reference-only attack",
                                            tooltip: timelineLimited
                                                ? "Burst uses the initial Corrosive snapshot. Sustained and DoT DPS are unavailable because Sentient Incision changes to the target faction element when Overguard breaks."
                                                : "This attack is reference-only with the current inputs; its displayed component values are not a scored DPS result.",
                                        };
                                    });
                                    const statusEffectBadges = [
                                        { label: "Viral Health", value: fmt(stats.viralHealthDamageBonus * 100, 0) + "%", sub: "health damage", tooltip: "Extra damage dealt to health from current Viral stacks." },
                                        { label: "Heat Armor Strip", value: fmt(stats.heatArmorStrip * 100, 0) + "%", sub: "armor removed", tooltip: "Armor removed by Heat status effects." },
                                        { label: "Corrosive Strip", value: fmt(stats.corrosiveArmorStrip * 100, 0) + "%", sub: "armor removed", tooltip: "Armor removed by Corrosive status stacks." },
                                        ...(stats.shatteringImpactBaseArmorPerHit > 0 ? [{ label: "Shattering Impact", value: `-${fmt(stats.shatteringImpactBaseArmorPerHit, 0)}`, sub: "base Armor / Impact hit", tooltip: "Permanently removes this much base Armor per melee hit with nonzero quantized Impact damage. It does not require an Impact status proc; level scaling applies, then percentage Heat/Corrosive strips." }] : []),
                                        { label: "Magnetic Shield", value: fmt(stats.magneticShieldDamageBonus * 100, 0) + "%", sub: "shield damage", tooltip: "Extra damage dealt to shields and overguard from Magnetic stacks." },
                                        { label: "Radiation Ally Dmg", value: fmt(stats.radiationAllyDamageBonus * 100, 0) + "%", sub: "friendly fire bonus", tooltip: "Potential ally damage bonus from accumulated Radiation stacks. Overguard suppresses this effect until the pool breaks." },
                                        { label: "Cold Slow", value: fmt(stats.coldSlow * 100, 0) + "%", sub: "move/attack slow", tooltip: "Movement and attack speed slow applied by Cold stacks." },
                                        { label: "Cold Crit Damage", value: fmt(stats.coldCritDamageBonus * 100, 0) + "%", sub: "crit damage bonus", tooltip: "Direct hits gain 10% critical damage on the first Cold stack and 5% per additional stack through nine; freezing at ten stacks raises the bonus to 100%. Area damage receives no bonus. The current weapon source does not classify every attack as area damage." },
                                        { label: "Puncture Dmg Down", value: fmt(stats.punctureEnemyDamageReduction * 100, 0) + "%", sub: "enemy damage reduction", tooltip: "How much enemy outgoing damage is reduced by Puncture stacks." },
                                        { label: "Puncture Crit", value: fmt(stats.punctureCritChanceBonus * 100, 0) + "%", sub: "crit chance bonus", tooltip: "Flat +5% critical chance per Puncture stack (up to +25%) for subsequent weapon hits. The bonus is omitted for attacks explicitly marked as area damage; the current weapon source does not classify every attack." },
                                        { label: "Impact Mercy", value: fmt(stats.impactMercyThresholdBonus * 100, 0) + "%", sub: "mercy threshold", tooltip: "Expected additional Mercy health-threshold bonus from Impact stacks (+8 percentage points each, up to +40%). Applies to heavy Mercy-eligible units only; target eligibility and Mercy outcomes are not modeled." },
                                        { label: `Blast / ${damageUnitLabel}`, value: fmt(stats.blastExpectedExpiryDamagePerShot), sub: "stack expiry damage", tooltip: `Expected damage from Blast stacks that expire naturally after one ${damageUnit}. Cap detonation is calculated in the finite encounter.` },
                                        { label: "Gas Radius", value: fmt(stats.gasCloudRadius, 2) + "m", sub: "cloud radius", tooltip: "Effective radius of the Gas cloud from current Gas stacks." },
                                        { label: "Tau Vulnerability", value: fmt(stats.tauStatusVulnerability * 100, 0) + "%", sub: "status vulnerability", tooltip: "+10% received Status Chance per Tau stack, up to +100%. The finite encounter carries expected Tau applications between sequential projectiles as a mean-field estimate; external Tau assumes one maintained stack. Tau and forced procs are not amplified." },
                                    ];
                                    const renderBadgeSection = (
                                        title: string,
                                        items: Array<{ label: string; value: string; sub?: string; tooltip?: string; highlight?: boolean; icon?: string }>,
                                        subtitle?: string,
                                    ) => {
                                        if (!items.length) return null;
                                        return (
                                            <div className="pt-2 border-t border-[color:var(--wf-border-subtle)]">
                                                <div className="text-[10px] text-[color:var(--wf-text-dim)] uppercase tracking-wide mb-1.5">
                                                    {title}
                                                    {subtitle ? <span className="normal-case font-normal text-[color:var(--wf-text-disabled)] ml-1">{subtitle}</span> : null}
                                                </div>
                                                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                                                    {items.map((item) => (
                                                        <StatBadge
                                                            key={item.label}
                                                            label={item.label}
                                                            value={item.value}
                                                            sub={item.sub}
                                                            tooltip={item.tooltip}
                                                            highlight={item.highlight}
                                                            icon={item.icon}
                                                        />
                                                    ))}
                                                </div>
                                            </div>
                                        );
                                    };

                                    return (
                                        <div key={atkIdx} className={weapon.attacks.length > 1 ? "border border-[color:var(--wf-border-subtle)] rounded-xl p-3 space-y-3" : "space-y-3"}>
                                            {label && (
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs font-semibold text-[color:var(--wf-text)]">{label}</span>
                                                {stats.chargeTimeSeconds !== null ? (
                                                    <span className="text-[9px] px-1.5 py-0.5 rounded border border-blue-700/40 bg-blue-950/30 text-blue-400">
                                                        {stats.chargeTimeSeconds.toFixed(2)}s charge
                                                    </span>
                                                ) : atk?.chargeTime != null && (
                                                        <span className="text-[9px] px-1.5 py-0.5 rounded border border-blue-700/40 bg-blue-950/30 text-blue-400">
                                                            {atk.chargeTime.toFixed(1)}s charge
                                                        </span>
                                                    )}
                                                </div>
                                            )}

                                            {renderBadgeSection(attackDpsUnavailable ? "Reference Stats" : "All Stats", allMetricBadges)}

                                            {/* Damage type breakdown */}
                                            {(() => {
                                                const rows = dmgRows(dmgSrc);
                                                if (!rows.length) return null;
                                                const total = rows.reduce((s, r) => s + r.v, 0);
                                                return (
                                                    <div className="pt-2 border-t border-[color:var(--wf-border-subtle)]">
                                                        <div className="text-[10px] text-[color:var(--wf-text-dim)] uppercase tracking-wide mb-1.5">
                                                            {attackDpsUnavailable ? "Reference Damage Types" : "Damage Types"}
                                                            <span className="normal-case font-normal text-[color:var(--wf-text-disabled)] ml-1">(hover for status effect)</span>
                                                        </div>
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {rows.map(e => (
                                                                <StatBadge key={e.k} label={e.l}
                                                                    value={fmt(e.v, 1)}
                                                                    sub={fmt((stats.procChanceByType[e.k as keyof typeof stats.procChanceByType] ?? (e.v / total)) * 100, 0) + "%"}
                                                                    tooltip={STATUS_TIPS[e.k]}
                                                                    icon={DAMAGE_TYPE_ICON[e.k]} />
                                                            ))}
                                                        </div>
                                                        <div className="text-[9px] text-[color:var(--wf-text-disabled)] mt-1.5">
                                                            Proc distribution uses the modded damage mix. Hover each type to see its status effect.
                                                        </div>
                                                        {attackSentientIncisionOverguardTimelineLimit && (
                                                            <div role="note" className="text-[9px] leading-relaxed text-amber-300 mt-1.5">
                                                                This damage mix is the initial Overguard Corrosive snapshot. Sentient Incision changes to the target faction element after Overguard breaks.
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })()}

                                            {renderBadgeSection(
                                                "Proc Chance By Type",
                                                procChanceRows.map((row) => ({
                                                    label: row.l,
                                                    value: fmt(row.v * 100, 1) + "%",
                                                    tooltip: STATUS_TIPS[row.k],
                                                    icon: DAMAGE_TYPE_ICON[row.k],
                                                })),
                                            )}

                                            {renderBadgeSection(
                                                attackSustainedDpsUnavailable ? "Reference Proc Rate By Type" : "Proc Rate By Type",
                                                procRateRows.map((row) => ({
                                                    label: row.l,
                                                    value: attackSustainedDpsUnavailable ? "Unavailable" : fmt(row.v, 2) + "/s",
                                                    sub: attackSustainedDpsUnavailable ? "not a sustained score" : undefined,
                                                    tooltip: attackSentientIncisionOverguardTimelineLimit
                                                        ? "The initial Overguard Corrosive snapshot does not model the later adaptive-element change, so per-type proc rates are unavailable."
                                                        : STATUS_TIPS[row.k],
                                                    icon: DAMAGE_TYPE_ICON[row.k],
                                                })),
                                                attackSustainedDpsUnavailable ? "(rate unavailable)" : undefined,
                                            )}

                                            {renderBadgeSection(
                                                attackSustainedDpsUnavailable ? "Reference Expected Stacks By Type" : "Expected Stacks By Type",
                                                stackRows.map((row) => ({
                                                    label: row.l,
                                                    value: attackSustainedDpsUnavailable ? "Unavailable" : fmt(row.v, 2),
                                                    sub: attackSustainedDpsUnavailable ? "not a sustained score" : undefined,
                                                    tooltip: attackSentientIncisionOverguardTimelineLimit
                                                        ? "Expected stacks require a timeline that updates Sentient Incision's damage type when Overguard breaks."
                                                        : STATUS_TIPS[row.k],
                                                    icon: DAMAGE_TYPE_ICON[row.k],
                                                })),
                                                attackSustainedDpsUnavailable ? "(timeline unavailable)" : undefined,
                                            )}

                                            {renderBadgeSection(
                                                attackSustainedDpsUnavailable ? "Reference DoT By Type" : "DoT By Type",
                                                dotDpsRows.map((row) => ({
                                                    label: row.l,
                                                    value: attackSustainedDpsUnavailable ? "Unavailable" : fmt(row.v),
                                                    sub: attackSustainedDpsUnavailable
                                                        ? `${fmt(dotShotRows.find((entry) => entry.k === row.k)?.v ?? 0)} reference / ${damageUnit}`
                                                        : `${fmt(dotShotRows.find((entry) => entry.k === row.k)?.v ?? 0)} / ${damageUnit}`,
                                                    tooltip: STATUS_TIPS[row.k],
                                                    icon: DAMAGE_TYPE_ICON[row.k],
                                                })),
                                                attackSustainedDpsUnavailable ? "(DPS unavailable)" : "(value = DPS)",
                                            )}

                                            {renderBadgeSection(
                                                "Forced Procs By Type",
                                                forcedProcRows.map((row) => ({
                                                    label: row.l,
                                                    value: fmt(row.v, 2),
                                                    sub: `forced per ${damageUnit}`,
                                                    tooltip: `Expected forced ${row.l} proc count per attack after multishot. Forced rolls do not use status chance; some weapon rules select outcomes by modded damage weights while others use a uniform distribution.`,
                                                    icon: DAMAGE_TYPE_ICON[row.k],
                                                })),
                                            )}

                                            {renderBadgeSection(
                                                "Additional Procs By Type",
                                                bonusProcRows.map((row) => ({
                                                    label: row.l,
                                                    value: fmt(row.v, 2),
                                                    sub: `additional per ${damageUnit}`,
                                                    tooltip: STATUS_TIPS[row.k],
                                                    icon: DAMAGE_TYPE_ICON[row.k],
                                                })),
                                            )}

                                            {renderBadgeSection(activeAttackDpsUnavailable ? "Reference Status Effects" : "Status Effects", statusEffectBadges)}

                                            {/* Crit tier warning */}
                                            {stats.critChance > 1 && (
                                                <div className="rounded-lg border border-amber-700/40 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-400/80">
                                                    {stats.critChance >= 2
                                                        ? `${fmt(stats.critChance * 100, 1)}% crit — guaranteed orange crits (${fmt((stats.critChance - Math.floor(stats.critChance)) * 100, 0)}% red per ${damageUnit})`
                                                        : `${fmt(stats.critChance * 100, 1)}% crit — guaranteed yellow crits (${fmt((stats.critChance - 1) * 100, 0)}% orange per ${damageUnit})`}
                                                </div>
                                            )}
                                            <div className="text-[10px] text-[color:var(--wf-text-disabled)]">
                                                Average crit tier: <span className="font-mono text-[color:var(--wf-text)]">{stats.averageCritTier.toFixed(2)}x</span>{" "}
                                                <span className="text-[color:var(--wf-text-dim)]">expected crit level per {damageUnit}</span>
                                            </div>
                                        </div>
                                    );
                                };

                                const hasMultipleAttacks = weapon.attacks.length > 1;
                                const firstShotChamberMods = [...new Set(allSlotsForCap
                                    .filter((mod): mod is ModEntry => !!mod && [
                                        "Charged Chamber",
                                        "Primed Chamber",
                                        "Primed Charged Chamber",
                                    ].includes(mod.name))
                                    .map((mod) => mod.name))];

                                return (
                                    <div className="space-y-4">
                                        <div className="flex items-center justify-between flex-wrap gap-2">
                                            <div className="text-sm font-semibold flex items-center gap-2">
                                                {activeAttackDpsUnavailable ? "Reference Stats · Scoring unavailable" : "Calculated Stats"}
                                                {factionOn && <span className="text-xs font-normal text-orange-400">vs {faction}</span>}
                                                {includeArcaneStats && arcane1 && arcane1.baseBonus && (
                                                    <span className="text-xs font-normal text-violet-400">+ {arcane1.name} (perm)</span>
                                                )}
                                            </div>
                                            {hasMultipleAttacks && (
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="text-[10px] text-[color:var(--wf-text-dim)] uppercase tracking-wide">Optimize for</span>
                                                    {weapon.attacks.map((atk, i) => (
                                                        <button key={i}
                                                            onClick={() => setSelectedAttackIdx(i)}
                                                            className={["rounded-full px-2.5 py-0.5 text-xs border transition-colors",
                                                                selectedAttackIdx === i
                                                                    ? "bg-[color:var(--wf-text-strong)] text-[color:var(--wf-bg-app)] border-[color:var(--wf-text-strong)]"
                                                                    : "border-[color:var(--wf-border-strong)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)]"].join(" ")}>
                                                            {atk.name}
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                        </div>

                                        {firstShotChamberMods.length > 0 && (
                                            <div role="note" className="rounded-lg border border-amber-700/40 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-300/90">
                                                {activeMetrics?.modded.infiniteAmmoActive
                                                    ? `${firstShotChamberMods.join(", ")} are excluded while Gale Force is assumed maintained: its infinite-ammo state prevents a magazine reload, so the first-shot bonus has already been spent.`
                                                    : `${firstShotChamberMods.join(", ")} apply to the first shot in each magazine; per-magazine DPS and first-shot / finite-encounter damage include the bonus.${weapon.hasGaleForceAmmoPassive ? " Gale Force trigger/refresh timing is not modeled; its maintained state is available in Fully stacked and Custom scenarios." : ""}`}
                                            </div>
                                        )}

                                        {renderAttackStats(
                                            hasMultipleAttacks ? selectedAttackIdx : 0,
                                            hasMultipleAttacks ? weapon.attacks[selectedAttackIdx]?.name : undefined,
                                        )}
                                    </div>
                                );
                            })()}
                                </div>
                            </div>
    );
}

export interface ModBuilderIncarnonModalProps {
    activeIncarnonTier: IncarnonTierEntry | null;
    incarnonDialogRef: RefObject<HTMLDivElement | null>;
    buildCfg: BuildCfg;
    setIncarnonPickerTier: (tier: IncarnonTier | null) => void;
    setIncarnonTierSelection: (tier: IncarnonTier, optionId: string) => void;
    clearIncarnonTierSelection: (tier: IncarnonTier) => void;
}

export function ModBuilderIncarnonModal({
    activeIncarnonTier,
    incarnonDialogRef,
    buildCfg,
    setIncarnonPickerTier,
    setIncarnonTierSelection,
    clearIncarnonTierSelection,
}: ModBuilderIncarnonModalProps) {
    if (!activeIncarnonTier) return null;
    return (
                                <div className="wf-modal-backdrop wf-dialog-frame fixed inset-0 z-50 flex items-center justify-center backdrop-blur-md">
                                    <div ref={incarnonDialogRef} className="wf-dialog relative max-h-full w-full max-w-5xl overflow-y-auto rounded-[2rem] border" role="dialog" aria-modal="true" aria-labelledby="incarnon-evolution-title" tabIndex={-1}>
                                        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/60 to-transparent" />
                                        <div className="px-6 pb-5 pt-6 sm:px-8 sm:pt-8">
                                            <div className="flex flex-wrap items-start justify-between gap-3">
                                                <div>
                                                    <div className="text-[11px] uppercase tracking-[0.35em] text-[color:var(--wf-accent-text)]">
                                                        Evolution {INCARNON_TIER_LABELS[activeIncarnonTier.tier]}
                                                    </div>
                                                    <h3 id="incarnon-evolution-title" className="mt-2 text-2xl font-semibold text-[color:var(--wf-text-strong)] sm:text-[2rem]">
                                                        {activeIncarnonTier.tier === 1 ? "Review Incarnon evolution" : "Choose an Incarnon perk"}
                                                    </h3>
                                                    <p className="mt-2 max-w-2xl text-sm leading-6 text-[color:var(--wf-text-muted)]">
                                                        {activeIncarnonTier.tier === 1
                                                            ? "Evolution I is the Incarnon-form baseline. Review what it changes, then enable or remove it for this build."
                                                            : "Pick the upgrade that should shape this build. The optimizer can branch across enabled tiers later if you turn path optimization on."}
                                                    </p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setIncarnonPickerTier(null)}
                                                    className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.22em] text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-accent-text)]"
                                                >
                                                    Close
                                                </button>
                                            </div>

                                            <div className={["mt-8 grid gap-4", activeIncarnonTier.options.length > 1 ? "lg:grid-cols-3" : ""].join(" ")}>
                                                {activeIncarnonTier.options.map((option, index) => {
                                                    const selected = buildCfg.incarnonSelectedOptionsByTier[activeIncarnonTier.tier] === option.id;
                                                    return (
                                                        <button
                                                            key={option.id}
                                                            type="button"
                                                            onClick={() => setIncarnonTierSelection(activeIncarnonTier.tier, option.id)}
                                                            className={[
                                                                "group relative overflow-hidden rounded-[1.6rem] border p-5 text-left transition-all duration-200",
                                                                selected
                                                                    ? "border-cyan-300/70 bg-cyan-400/10 shadow-[0_0_0_1px_rgba(34,211,238,0.12),0_0_36px_rgba(34,211,238,0.18),inset_0_0_24px_rgba(34,211,238,0.14)]"
                                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] hover:border-cyan-300/35 hover:bg-[color:var(--wf-surface-1)]",
                                                            ].join(" ")}
                                                        >
                                                            <div className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-cyan-200/50 to-transparent opacity-80" />
                                                            <div className="flex items-start justify-between gap-4">
                                                                <div>
                                                                    <div className="text-[10px] uppercase tracking-[0.32em] text-[color:var(--wf-accent-text)]">Perk {index + 1}</div>
                                                                    <div className="mt-3 text-lg font-semibold text-[color:var(--wf-text-strong)]">{option.name}</div>
                                                                </div>
                                                                <span
                                                                    className={[
                                                                        "flex h-12 w-12 items-center justify-center rounded-full border text-sm font-semibold transition-all",
                                                                        selected
                                                                            ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)] shadow-[0_0_0_1px_var(--wf-selection-border)]"
                                                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] group-hover:border-[color:var(--wf-border-accent)] group-hover:text-[color:var(--wf-accent-text)]",
                                                                    ].join(" ")}
                                                                >
                                                                    {INCARNON_TIER_LABELS[activeIncarnonTier.tier]}
                                                                </span>
                                                            </div>
                                                            <div className="mt-5 space-y-2">
                                                                {option.descriptionLines.map((line, lineIndex) => (
                                                                    <div key={`${option.id}-line-${lineIndex}`} className="text-sm leading-6 text-[color:var(--wf-text)]/92">
                                                                        {line}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                            {option.notes.length > 0 && (
                                                                <div className="mt-5 border-t border-[color:var(--wf-border-subtle)] pt-4 text-xs leading-5 text-[color:var(--wf-text-muted)]">
                                                                    {option.notes.join(" ")}
                                                                </div>
                                                            )}
                                                            {option.model.unsupportedLines.length > 0 && (
                                                                <div className="mt-4 rounded-xl border border-amber-400/25 bg-amber-950/20 px-3 py-2.5 text-xs leading-5 text-amber-100">
                                                                    <div className="font-semibold">Not included in stats or optimizer scoring</div>
                                                                    <ul className="mt-1 list-disc space-y-1 pl-4 text-amber-100/80">
                                                                        {option.model.unsupportedLines.map((line, lineIndex) => (
                                                                            <li key={`${option.id}-unsupported-${lineIndex}`}>{line}</li>
                                                                        ))}
                                                                    </ul>
                                                                </div>
                                                            )}
                                                        </button>
                                                    );
                                                })}
                                            </div>

                                            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-cyan-400/10 pt-5">
                                                <div className="text-xs uppercase tracking-[0.22em] text-[color:var(--wf-text-dim)]">
                                                    {buildCfg.incarnonSelectedOptionsByTier[activeIncarnonTier.tier]
                                                        ? "Current tier is active"
                                                        : "Tier is currently inactive"}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-3">
                                                    {buildCfg.incarnonSelectedOptionsByTier[activeIncarnonTier.tier] && (
                                                        <button
                                                            type="button"
                                                            onClick={() => clearIncarnonTierSelection(activeIncarnonTier.tier)}
                                                            className="rounded-full border border-rose-400/25 bg-rose-950/20 px-4 py-2 text-xs font-semibold uppercase tracking-[0.22em] text-rose-200 transition-colors hover:border-rose-300/40 hover:text-rose-100"
                                                        >
                                                            Remove Evolution
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => setIncarnonPickerTier(null)}
                                                        className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.22em] text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-accent-text)]"
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
    );
}

export interface ModBuilderMathModalProps {
    showMathWindow: boolean;
    setShowMathWindow: (show: boolean) => void;
    mathDialogRef: RefObject<HTMLDivElement | null>;
    activeAttackDpsUnavailable: boolean;
    activeCalcWeapon: WeaponEntry | null;
    displayedMath: BuildMathBreakdown | null;
}

export function ModBuilderMathModal({
    showMathWindow,
    setShowMathWindow,
    mathDialogRef,
    activeAttackDpsUnavailable,
    activeCalcWeapon,
    displayedMath,
}: ModBuilderMathModalProps) {
    if (!showMathWindow) return null;
    return (
                                <div
                                    className="wf-modal-backdrop wf-dialog-frame fixed inset-0 z-50 flex items-center justify-center backdrop-blur-md"
                                    onClick={() => setShowMathWindow(false)}
                                >
                                    <div
                                        ref={mathDialogRef}
                                        className="wf-dialog relative w-full max-w-6xl overflow-hidden rounded-[2rem] border"
                                        role="dialog"
                                        aria-modal="true"
                                        aria-labelledby="mod-builder-math-title"
                                        tabIndex={-1}
                                        onClick={(event) => event.stopPropagation()}
                                    >
                                        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/60 to-transparent" />
                                        <div className="max-h-[88vh] overflow-y-auto px-6 pb-6 pt-6 sm:px-8 sm:pt-8">
                                            <div className="flex flex-wrap items-start justify-between gap-3">
                                                <div>
                                                    <div className="text-[11px] uppercase tracking-[0.35em] text-[color:var(--wf-accent-text)]">
                                                        Detailed Build Math
                                                    </div>
                                                    <h3 id="mod-builder-math-title" className="mt-2 text-2xl font-semibold text-[color:var(--wf-text-strong)] sm:text-[2rem]">
                                                        Full calculation trace
                                                    </h3>
                                                    <p className="mt-2 max-w-3xl text-sm leading-6 text-[color:var(--wf-text)]/80">
                                                        This window shows the calculator inputs, intermediate values, and final outputs for the current build.
                                                    </p>
                                                    <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">Rules reviewed {DAMAGE_RULESET.lastVerified}; calculation and encounter-model limits are documented.</p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setShowMathWindow(false)}
                                                    className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.22em] text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-info)]"
                                                >
                                                    Close
                                                </button>
                                            </div>

                                            {activeAttackDpsUnavailable && (
                                                <div role="note" className="mt-6 rounded-xl border border-amber-700/40 bg-amber-950/20 px-4 py-3 text-xs leading-relaxed text-amber-200/90">
                                                    Reference-only math: this trace retains per-attack component arithmetic for inspection, but the current attack inputs do not produce target damage, DPS, or TTK scores.
                                                    {activeCalcWeapon?.selectedAttackModelLimitation?.sourceUrl && (
                                                        <> <a href={activeCalcWeapon.selectedAttackModelLimitation.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">Wiki source</a></>
                                                    )}
                                                </div>
                                            )}

                                            {displayedMath ? (
                                                <div className="mt-8 grid gap-4 lg:grid-cols-2">
                                                    {displayedMath.sections.map((section) => (
                                                        <div key={section.title} className="overflow-hidden rounded-[1.5rem] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]">
                                                            <div className="border-b border-cyan-400/10 bg-cyan-400/5 px-5 py-4">
                                                                <div className="text-[10px] uppercase tracking-[0.32em] text-[color:var(--wf-info)]">{section.title}</div>
                                                            </div>
                                                            <div className="space-y-2 px-5 py-4">
                                                                {section.lines.map((line, idx) => (
                                                                    <div key={idx} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-[11px] leading-5 text-[color:var(--wf-text)] break-words">
                                                                        <span className="font-mono">{line}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <div className="mt-8 rounded-[1.5rem] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-5 py-5 text-sm text-[color:var(--wf-text-muted)]">
                                                    No math snapshot is available yet for this build state.
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
    );
}
