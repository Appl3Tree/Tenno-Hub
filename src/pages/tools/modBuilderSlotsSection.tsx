import { useState } from "react";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import type { ArcaneEntry } from "../../domain/catalog/arcaneCatalog";
import type { ModEntry } from "../../domain/catalog/modCatalog";
import { supportsStanceLikeMods, type WeaponEntry } from "../../domain/catalog/weaponCatalog";
import { getArcaneEffectAtRank } from "../../domain/logic/arcaneEffects";
import type { OptimizeGoal, TargetProfileOverride } from "../../domain/logic/buildOptimizer";
import { effectiveDrain } from "../../domain/logic/capacityCalc";
import type { TargetProfileAssumptions } from "../../domain/logic/buildOptimizer";
import { getBuilderDisplayModName, SLOT_COUNT, type DragSlotRef } from "./modBuilderHelpers";
import { ArcaneSlot, ModSlot } from "./modBuilderPanels";

export interface ModBuilderSlotsSectionProps {
    weapon: WeaponEntry;
    activeCalcWeapon: WeaponEntry | null;
    targetHeadIsWeakPoint: boolean;
    factionOn: boolean;
    faction: string;
    activeTargetAssumptions: TargetProfileAssumptions;
    targetProfileOverride: TargetProfileOverride | undefined;
    deadlyManeuversShotsRemaining: number;
    criticalPrecisionHeadshotProjectiles: number;
    unseenDreadInvisibilityActive: boolean;
    criticalMutationPriorKills: number;
    necrophagicVigorHealthDrained: number;
    battacorAltFireChargeCount: number;
    sentientBarrageNextDischargeReady: boolean;
    strainInfectionCystsAtImpact: number;
    tennokaiBlockedHitsBetweenHeavy: number;
    goal: OptimizeGoal;
    slots: (ModEntry | null)[];
    ranks: number[];
    slotPols: string[];
    compatMods: ModEntry[];
    usedGroups: Set<string>;
    ownedSet: Set<string>;
    excluded: Set<string>;
    handleSlotChange: (i: number, mod: ModEntry | null) => void;
    handleRankChange: (i: number, r: number) => void;
    handlePolChange: (i: number, p: string) => void;
    stanceMod: ModEntry | null;
    stanceRank: number;
    stancePol: string;
    stanceMods: ModEntry[];
    fixedStanceMod: ModEntry | null;
    setStanceMod: (mod: ModEntry | null) => void;
    setStanceRank: (rank: number) => void;
    setStancePol: (pol: string) => void;
    hasExilus: boolean;
    setHasExilus: (updater: (v: boolean) => boolean) => void;
    exilusMod: ModEntry | null;
    exilusRank: number;
    exilusPol: string;
    setExilusMod: (mod: ModEntry | null) => void;
    setExilusRank: (rank: number) => void;
    setExilusPol: (pol: string) => void;
    handleExilusChange: (_: number, mod: ModEntry | null) => void;
    toggleExclude: (uniqueName: string) => void;
    draggedSlot: DragSlotRef | null;
    dragOverSlot: DragSlotRef | null;
    setDraggedSlot: (ref: DragSlotRef | null) => void;
    setDragOverSlot: (ref: DragSlotRef | null) => void;
    canSwapSlots: (source: DragSlotRef | null, target: DragSlotRef | null) => boolean;
    handleDropSwap: (target: DragSlotRef) => void;
    onSwapSlots: (source: DragSlotRef, target: DragSlotRef) => void;
    arcane1: ArcaneEntry | null;
    arcane1Rank: number;
    setArcane1: (arcane: ArcaneEntry | null) => void;
    setArcane1Rank: (rank: number) => void;
    includeArcaneStats: boolean;
    setIncludeArcaneStats: (updater: (v: boolean) => boolean) => void;
    weaponArcanes: ArcaneEntry[];
    optArcane: boolean;
    warframeArmorInput: string;
    setWarframeArmorInput: (value: string) => void;
    warframeArmor: number | undefined;
    warframeEnergyArcanePanel: React.ReactNode;
}

const MAIN_SLOT_CHOICES = Array.from({ length: SLOT_COUNT }, (_, index) => ({
    id: String(index), name: `Slot ${index + 1}`, ref: { kind: "main", index } as const,
}));
const EXILUS_CHOICE = { id: "exilus", name: "Exilus", ref: { kind: "exilus", index: 0 } } as const;
const SLOT_CONTROL = "min-h-11 w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-2 text-[color:var(--wf-text)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-accent-primary)]";

export function SlotReorderControls({ slots, hasExilus, exilusMod, canSwapSlots, onSwapSlots }: Pick<
    ModBuilderSlotsSectionProps, "slots" | "hasExilus" | "exilusMod" | "canSwapSlots" | "onSwapSlots"
>) {
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const [announcement, setAnnouncement] = useState("");
    const choices = hasExilus ? [...MAIN_SLOT_CHOICES, EXILUS_CHOICE] : MAIN_SLOT_CHOICES;
    const sources = choices.flatMap((choice) => {
        const mod = choice.ref.kind === "exilus" ? exilusMod : slots[choice.ref.index];
        return mod ? [{ ...choice, modName: getBuilderDisplayModName(mod) }] : [];
    });
    if (sources.length === 0) return null;
    const source = sources.find((choice) => choice.id === from);
    const destinations = source ? choices.filter((choice) => canSwapSlots(source.ref, choice.ref)) : [];
    const destination = destinations.find((choice) => choice.id === to);
    return (
        <div role="group" aria-label="Reorder mods" className="space-y-2 rounded-xl border border-[color:var(--wf-border-subtle)] p-2.5 text-xs">
            <p className="text-[color:var(--wf-text-muted)]">Move or swap mods to change elemental order. Slot polarities stay in place.</p>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                <label className="min-w-0 space-y-1">
                    <span>Move mod from slot</span>
                    <select className={SLOT_CONTROL} value={source?.id ?? ""} onChange={(event) => { setFrom(event.currentTarget.value); setTo(""); setAnnouncement(""); }}>
                        <option value="">Select a mod</option>
                        {sources.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}: {choice.modName}</option>)}
                    </select>
                </label>
                <label className="min-w-0 space-y-1">
                    <span>Move mod to slot</span>
                    <select className={SLOT_CONTROL} disabled={!source} value={destination?.id ?? ""} onChange={(event) => { setTo(event.currentTarget.value); setAnnouncement(""); }}>
                        <option value="">Select a destination</option>
                        {destinations.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
                    </select>
                </label>
                <button type="button" aria-disabled={!destination} className={`${SLOT_CONTROL} hover:bg-[color:var(--wf-hover)] aria-disabled:opacity-50`}
                    onClick={() => {
                        if (!source || !destination) return;
                        onSwapSlots(source.ref, destination.ref);
                        setFrom(destination.id);
                        setTo("");
                        setAnnouncement(`Moved ${source.modName} to ${destination.name}.`);
                    }}>
                    Move / Swap Mod
                </button>
            </div>
            <p role="status" className="sr-only">{announcement}</p>
        </div>
    );
}

export function ModBuilderSlotsSection({
    weapon,
    activeCalcWeapon,
    targetHeadIsWeakPoint,
    factionOn,
    faction,
    activeTargetAssumptions,
    targetProfileOverride,
    deadlyManeuversShotsRemaining,
    criticalPrecisionHeadshotProjectiles,
    unseenDreadInvisibilityActive,
    criticalMutationPriorKills,
    necrophagicVigorHealthDrained,
    battacorAltFireChargeCount,
    sentientBarrageNextDischargeReady,
    strainInfectionCystsAtImpact,
    tennokaiBlockedHitsBetweenHeavy,
    goal,
    slots,
    ranks,
    slotPols,
    compatMods,
    usedGroups,
    ownedSet,
    excluded,
    handleSlotChange,
    handleRankChange,
    handlePolChange,
    stanceMod,
    stanceRank,
    stancePol,
    stanceMods,
    fixedStanceMod,
    setStanceMod,
    setStanceRank,
    setStancePol,
    hasExilus,
    setHasExilus,
    exilusMod,
    exilusRank,
    exilusPol,
    setExilusMod,
    setExilusRank,
    setExilusPol,
    handleExilusChange,
    toggleExclude,
    draggedSlot,
    dragOverSlot,
    setDraggedSlot,
    setDragOverSlot,
    canSwapSlots,
    handleDropSwap,
    onSwapSlots,
    arcane1,
    arcane1Rank,
    setArcane1,
    setArcane1Rank,
    includeArcaneStats,
    setIncludeArcaneStats,
    weaponArcanes,
    optArcane,
    warframeArmorInput,
    setWarframeArmorInput,
    warframeArmor,
    warframeEnergyArcanePanel,
}: ModBuilderSlotsSectionProps) {
    const sharedSlotProps = {
        headIsWeakPoint: targetHeadIsWeakPoint,
        selectedAttackName: activeCalcWeapon?.selectedAttackName,
        selectedAttackTrigger: activeCalcWeapon?.trigger,
        selectedAttackIsAreaDamage: activeCalcWeapon?.selectedAttackIsAreaDamage,
        targetFaction: factionOn ? faction : "",
        targetHasOverguard: activeTargetAssumptions.overguard > 0,
        targetHasShields: activeTargetAssumptions.shields > 0,
        selectedAttackUsesSlamDamageBonus: activeCalcWeapon?.selectedAttackUsesSlamDamageBonus === true,
        selectedWeaponId: `items:${weapon.sourceUniqueName ?? weapon.uniqueName}`,
        selectedWeaponName: activeCalcWeapon?.name ?? weapon.name,
        selectedAttackHeadshotRate: activeTargetAssumptions.headshotHitRate,
        deadlyManeuversShotsRemaining,
        criticalPrecisionHeadshotProjectiles,
        unseenDreadInvisibilityActive,
        criticalMutationPriorKills,
        necrophagicVigorHealthDrained,
        battacorAltFireChargeCount,
        sentientBarrageNextDischargeReady,
        strainInfectionCystsAtImpact,
        selectedSwipeTargetCount: targetProfileOverride?.nearbySwipeTargetCount ?? 0,
        selectedVulcanBlitzEnemyCount: targetProfileOverride?.nearbyVulcanBlitzEnemyCount ?? 0,
        selectedVulcanBlitzAverageDistanceMeters: targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters ?? 0,
        selectedAcidShellsEnemyCount: targetProfileOverride?.nearbyAcidShellsEnemyCount ?? 0,
        selectedAcidShellsAverageDistanceMeters: targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters ?? 0,
        selectedThermomagneticShellsEnemyCount: targetProfileOverride?.nearbyThermomagneticShellsEnemyCount ?? 0,
        selectedThermomagneticShellsAverageDistanceMeters: targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters ?? 0,
        selectedCombustionBeamEnemyCount: targetProfileOverride?.nearbyCombustionBeamEnemyCount ?? 0,
        selectedCombustionBeamAverageDistanceMeters: targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters ?? 0,
        selectedTargetIsSteelPath: targetProfileOverride?.isSteelPathTarget === true,
        selectedTennokaiBlockedHitsBetweenHeavy: tennokaiBlockedHitsBetweenHeavy,
        selectedGoal: goal,
    };

    const arcaneBlock = (
        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] p-3 self-start">
            <div className="mb-2 flex items-center justify-between">
                <div className="text-[10px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Arcane</div>
                {arcane1 && (
                    <button type="button" aria-label="Include Arcane stats" aria-pressed={includeArcaneStats}
                        onClick={() => setIncludeArcaneStats(v => !v)}
                        className={[
                            "min-h-11 rounded-full border px-2 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-violet-400",
                            includeArcaneStats
                                ? "border-violet-700/60 bg-violet-950/30 text-violet-300"
                                : "border-[color:var(--wf-border-strong)] text-[color:var(--wf-text-dim)]",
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
                    <label htmlFor="warframe-armor-input" className="block text-[10px] font-semibold text-[color:var(--wf-text)]">Warframe Armor · Primary Bulwark</label>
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
                        className="w-full rounded-md border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-disabled)]"
                    />
                    <p className="text-[9px] leading-relaxed text-[color:var(--wf-text-dim)]">Damage scales from armor above 1,000 and caps at 1,500. The value is saved with this planner build.</p>
                    {(arcane1?.armorScaledWeaponDamage || optArcane) && warframeArmor === undefined && (
                        <p role="status" className="text-[9px] leading-relaxed text-amber-300">Enter Warframe Armor to enable Primary Bulwark.</p>
                    )}
                    {arcane1?.armorScaledWeaponDamage && warframeArmor !== undefined && (
                        <p className="text-[9px] text-violet-300">Selected rank bonus: +{(((getArcaneEffectAtRank(arcane1, arcane1Rank, warframeArmor)?.damageBonus ?? 0) * 100).toFixed(1))}% base weapon damage.</p>
                    )}
                </div>
            )}
            {warframeEnergyArcanePanel}
        </div>
    );

    const exilusBlock = (
        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] p-2 2xl:col-start-3">
            <div className="mb-2 flex items-center justify-between text-[10px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">
                <span>Exilus</span>
                <button type="button" aria-label="Install Exilus Adapter" aria-pressed={hasExilus}
                    onClick={() => { setHasExilus(v => !v); if (hasExilus) { setExilusMod(null); setExilusRank(0); } }}
                    className="min-h-11 rounded-full border border-[color:var(--wf-border-strong)] px-2 text-xs text-[color:var(--wf-text)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-accent-primary)]">
                    {hasExilus ? "Installed" : "Unlock"}
                </button>
            </div>
            {hasExilus ? (
                <ModSlot {...sharedSlotProps} key={`${weapon.uniqueName}:exilus`} index={0} label="Exilus" mod={exilusMod} rank={exilusRank}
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
                <div className="rounded-lg border border-dashed border-[color:var(--wf-border-strong)] px-3 py-6 text-center text-[11px] text-[color:var(--wf-text-disabled)]">
                    Requires an Exilus Adapter.
                </div>
            )}
        </div>
    );

    const mainSlotsGrid = (
        <div className="grid auto-rows-[minmax(216px,auto)] grid-cols-2 2xl:grid-cols-4 gap-3">
            {slots.map((mod, i) => (
                <ModSlot {...sharedSlotProps} key={`${weapon.uniqueName}:main:${i}`} index={i} mod={mod} rank={ranks[i] ?? 0}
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
    );

    return (
        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-4">
            <div className="flex items-center justify-between mb-3">
                <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--wf-text-dim)]">Mod Configuration</div>
                    <div className="text-sm text-[color:var(--wf-text)]">
                        {supportsStanceLikeMods(weapon)
                            ? "8 standard slots, plus stance/exilus/arcane support."
                            : "8 standard slots, plus exilus/arcane support where the weapon type allows it."}
                    </div>
                </div>
                <div className="text-[10px] text-[color:var(--wf-text-dim)]">{slots.filter(Boolean).length}/{SLOT_COUNT} slots filled</div>
            </div>

            <div className="space-y-3">
                <SlotReorderControls slots={slots} hasExilus={hasExilus} exilusMod={exilusMod} canSwapSlots={canSwapSlots} onSwapSlots={onSwapSlots} />
                {supportsStanceLikeMods(weapon) ? (
                    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_280px]">
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 2xl:grid-cols-4 gap-3">
                                <div className="hidden 2xl:block" />
                                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] p-2 2xl:col-start-2">
                                    <div className="mb-2 flex items-center justify-between text-[10px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">
                                        <span>Stance</span>
                                    </div>
                                    {stanceMods.length > 0 ? (
                                        <ModSlot {...sharedSlotProps} key={`${weapon.uniqueName}:stance`} index={0} label="Stance" mod={stanceMod} rank={stanceRank}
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
                                        <div className="rounded-lg border border-dashed border-[color:var(--wf-border-strong)] px-3 py-6 text-center text-[11px] text-[color:var(--wf-text-disabled)]">
                                            No stance slot available.
                                        </div>
                                    )}
                                    {fixedStanceMod && (
                                        <div className="mt-2 text-[10px] text-[color:var(--wf-text-dim)]">
                                            This exalted weapon uses a permanent built-in stance.
                                        </div>
                                    )}
                                </div>
                                {exilusBlock}
                                <div className="hidden 2xl:block" />
                            </div>
                            {mainSlotsGrid}
                        </div>
                        {arcaneBlock}
                    </div>
                ) : (
                    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_280px]">
                        <div className="space-y-3">
                            {mainSlotsGrid}
                        </div>
                        <div className="flex min-h-[435px] flex-col justify-center gap-3">
                            {arcaneBlock}
                            {exilusBlock}
                        </div>
                    </div>
                )}

                {(() => {
                    const equippedRiven = slots.find((m) => m?.compatBucket === "Riven") ?? null;
                    return (
                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-[color:var(--wf-text-dim)]">
                            {equippedRiven ? (
                                <>
                                    <CatalogThumb
                                        customWeaponId={`items:${weapon.sourceUniqueName ?? weapon.uniqueName}`}
                                        customWeaponName={weapon.name}
                                        entityKind="mod"
                                        name={equippedRiven.name}
                                        size="xs"
                                    />
                                    <span className="text-[color:var(--wf-text-muted)]">
                                        Equipped Riven: <strong className="font-semibold text-[color:var(--wf-text-strong)]">{equippedRiven.name}</strong>
                                    </span>
                                </>
                            ) : (
                                <span>Rivens are configured by selecting a Riven from any standard mod slot.</span>
                            )}
                        </div>
                    );
                })()}
            </div>
        </div>
    );
}
