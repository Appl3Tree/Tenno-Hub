import type { Dispatch, SetStateAction } from "react";
import { ENEMY_PROFILES, type EnemyProfile } from "../../domain/catalog/enemyProfiles";
import type { WeaponEntry } from "../../domain/catalog/weaponCatalog";
import { STATUS_DAMAGE_TYPES, type StatusDamageType } from "../../domain/logic/damageRuleset";
import { EXIMUS_BASE_OVERGUARD, type EnemyScalingFaction } from "../../domain/logic/enemyScaling";
import { ENEMY_SCALING_FACTIONS, FACTIONS } from "./modBuilderHelpers";
import { InfoHint } from "../../ui/components/InfoHint";

export interface ModBuilderTargetPanelProps {
    weapon: WeaponEntry | null;
    activeCalcWeapon: WeaponEntry | null;
    factionOn: boolean;
    faction: string;
    setFaction: (value: string) => void;
    selectedEnemyProfileId: string;
    setSelectedEnemyProfileId: (value: string) => void;
    selectedEnemyProfile: EnemyProfile | undefined;
    selectEnemyProfile: (profileId: string) => void;
    headshotRatePercent: number;
    setHeadshotRatePercent: (value: number) => void;
    useCustomTargetStats: boolean;
    setUseCustomTargetStats: (value: boolean) => void;
    nearbySwipeTargetCount: number;
    setNearbySwipeTargetCount: (value: number) => void;
    nearbyVulcanBlitzEnemyCount: number;
    setNearbyVulcanBlitzEnemyCount: (value: number) => void;
    nearbyVulcanBlitzAverageDistanceMeters: number;
    setNearbyVulcanBlitzAverageDistanceMeters: (value: number) => void;
    nearbyAcidShellsEnemyCount: number;
    setNearbyAcidShellsEnemyCount: (value: number) => void;
    nearbyAcidShellsAverageDistanceMeters: number;
    setNearbyAcidShellsAverageDistanceMeters: (value: number) => void;
    nearbyThermomagneticShellsEnemyCount: number;
    setNearbyThermomagneticShellsEnemyCount: (value: number) => void;
    nearbyThermomagneticShellsAverageDistanceMeters: number;
    setNearbyThermomagneticShellsAverageDistanceMeters: (value: number) => void;
    nearbyCombustionBeamEnemyCount: number;
    setNearbyCombustionBeamEnemyCount: (value: number) => void;
    nearbyCombustionBeamAverageDistanceMeters: number;
    setNearbyCombustionBeamAverageDistanceMeters: (value: number) => void;
    nearbyEnemyCount: number;
    setNearbyEnemyCount: (value: number) => void;
    nearbyGasOuterEnemyCount: number;
    setNearbyGasOuterEnemyCount: (value: number) => void;
    nearbyBlastEnemyCount: number;
    setNearbyBlastEnemyCount: (value: number) => void;
    bossBlastStackCap: boolean;
    setBossBlastStackCap: (value: boolean) => void;
    punctureVipStackCap: boolean;
    setPunctureVipStackCap: (value: boolean) => void;
    isEximus: boolean;
    setIsEximus: (value: boolean) => void;
    isSteelPath: boolean;
    setIsSteelPath: (value: boolean) => void;
    scaleCustomTargetByLevel: boolean;
    setScaleCustomTargetByLevel: (value: boolean) => void;
    enemyScalingFaction: EnemyScalingFaction;
    setEnemyScalingFaction: (value: EnemyScalingFaction) => void;
    enemyBaseLevel: number;
    setEnemyBaseLevel: (value: number) => void;
    enemyCurrentLevel: number;
    setEnemyCurrentLevel: (value: number) => void;
    customTargetStats: { armor: number; health: number; shields: number; overguard: number };
    setCustomTargetStats: Dispatch<SetStateAction<{ armor: number; health: number; shields: number; overguard: number }>>;
    resolvedCustomTargetStats: { armor: number; health: number; shields: number; overguard: number };
    customToxinBypassesShields: boolean;
    setCustomToxinBypassesShields: (value: boolean) => void;
    enemyShieldGateHitMode: "body" | "weakspot" | "blockedArea";
    setEnemyShieldGateHitMode: (value: "body" | "weakspot" | "blockedArea") => void;
    targetStatusImmunities: StatusDamageType[];
    setTargetStatusImmunities: Dispatch<SetStateAction<StatusDamageType[]>>;
}

export function ModBuilderTargetPanel({
    weapon,
    activeCalcWeapon,
    factionOn,
    faction,
    setFaction,
    selectedEnemyProfileId,
    setSelectedEnemyProfileId,
    selectedEnemyProfile,
    selectEnemyProfile,
    headshotRatePercent,
    setHeadshotRatePercent,
    useCustomTargetStats,
    setUseCustomTargetStats,
    nearbySwipeTargetCount,
    setNearbySwipeTargetCount,
    nearbyVulcanBlitzEnemyCount,
    setNearbyVulcanBlitzEnemyCount,
    nearbyVulcanBlitzAverageDistanceMeters,
    setNearbyVulcanBlitzAverageDistanceMeters,
    nearbyAcidShellsEnemyCount,
    setNearbyAcidShellsEnemyCount,
    nearbyAcidShellsAverageDistanceMeters,
    setNearbyAcidShellsAverageDistanceMeters,
    nearbyThermomagneticShellsEnemyCount,
    setNearbyThermomagneticShellsEnemyCount,
    nearbyThermomagneticShellsAverageDistanceMeters,
    setNearbyThermomagneticShellsAverageDistanceMeters,
    nearbyCombustionBeamEnemyCount,
    setNearbyCombustionBeamEnemyCount,
    nearbyCombustionBeamAverageDistanceMeters,
    setNearbyCombustionBeamAverageDistanceMeters,
    nearbyEnemyCount,
    setNearbyEnemyCount,
    nearbyGasOuterEnemyCount,
    setNearbyGasOuterEnemyCount,
    nearbyBlastEnemyCount,
    setNearbyBlastEnemyCount,
    bossBlastStackCap,
    setBossBlastStackCap,
    punctureVipStackCap,
    setPunctureVipStackCap,
    isEximus,
    setIsEximus,
    isSteelPath,
    setIsSteelPath,
    scaleCustomTargetByLevel,
    setScaleCustomTargetByLevel,
    enemyScalingFaction,
    setEnemyScalingFaction,
    enemyBaseLevel,
    setEnemyBaseLevel,
    enemyCurrentLevel,
    setEnemyCurrentLevel,
    customTargetStats,
    setCustomTargetStats,
    resolvedCustomTargetStats,
    customToxinBypassesShields,
    setCustomToxinBypassesShields,
    enemyShieldGateHitMode,
    setEnemyShieldGateHitMode,
    targetStatusImmunities,
    setTargetStatusImmunities,
}: ModBuilderTargetPanelProps) {
    return (
        <div className="min-h-[34px] flex flex-col items-start justify-start gap-2 lg:items-end">
            {weapon?.tags.includes("KAVAT_WEAPON") && (
                <div className="mb-2 w-full space-y-2 rounded-lg border border-sky-900/60 bg-sky-950/20 p-2.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                        <div className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text)]">
                            <label htmlFor="planner-swipe-target-count">Swipe neighbors hit</label>
                            <InfoHint label="Kavat Swipe neighbor details">Enter neighbors your Kavat actually reaches and hits; the optimizer caps them at Swipe's rank (+1 to +4) and assumes they are within its added 0.5–2m reach. Burst and Scaling use a group estimate with 0.8 follow-through per successive target as a Claws proxy. Target spacing, target selection, and companion movement are not simulated. This does not change single-target stats, TTK, or 5s Avg DPS. Sources: <a href="https://wiki.warframe.com/w/Swipe" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Swipe</a>, <a href="https://wiki.warframe.com/w/Blocking#Follow_Through" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Follow Through</a>.</InfoHint>
                        </div>
                        <input
                            id="planner-swipe-target-count"
                            aria-label="Additional same-profile enemies actually hit per Swipe strike"
                            type="number"
                            min={0}
                            max={4}
                            step={1}
                            value={nearbySwipeTargetCount}
                            onChange={(event) => setNearbySwipeTargetCount(Math.max(0, Math.min(4, Math.floor(Number(event.target.value) || 0))))}
                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                        />
                    </div>
                    <p className="text-[10px] text-[color:var(--wf-text-muted)]">Group estimate enabled · single-target stats unchanged.</p>
                </div>
            )}
            {weapon?.name === "Jat Kittag" && (
                <div className="mb-2 w-full space-y-2 rounded-lg border border-amber-900/60 bg-amber-950/20 p-2.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                        <label htmlFor="planner-vulcan-blitz-neighbor-count" className="text-[10px] text-[color:var(--wf-text)]">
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
                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                        />
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                        <label htmlFor="planner-vulcan-blitz-mean-distance" className="text-[10px] text-[color:var(--wf-text)]">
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
                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                        />
                    </div>
                    <p className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">Burst group explosion estimate only <InfoHint label="Vulcan Blitz group estimate details">Burst's group damage-rate estimate treats each attack event as a fresh same-profile health-only primary that the average direct Jat Kittag Normal Attack hit kills, then scores one Vulcan Blitz explosion against the entered neighbors. Targets with Shields or Overguard are excluded because this estimate does not sequence those pools or Shield Gate. Enter neighbors with line of sight; their mean distance is used with the selected rank's 1–6m radius and linear falloff. Starting Health stands in for Max Health. Neighbor depletion and explosion kills do not chain; stealth's 8× bonus, Scaling, finite TTK, and 5s Avg DPS are excluded. <a href="https://wiki.warframe.com/w/Vulcan_Blitz" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">WARFRAME Wiki: Vulcan Blitz</a></InfoHint></p>
                </div>
            )}
            {(weapon?.name === "Sobek" || weapon?.name === "Kuva Sobek") && (
                <div className="mb-2 w-full space-y-2 rounded-lg border border-amber-900/60 bg-amber-950/20 p-2.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                        <label htmlFor="planner-acid-shells-neighbor-count" className="text-[10px] text-[color:var(--wf-text)]">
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
                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                        />
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                        <label htmlFor="planner-acid-shells-mean-distance" className="text-[10px] text-[color:var(--wf-text)]">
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
                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                        />
                    </div>
                    <p className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">Burst group explosion estimate only <InfoHint label="Acid Shells group estimate details">Burst scores this group estimate only when the expected direct Normal Attack hit kills a fresh, health-only primary. It applies the selected rank's flat Corrosive plus Max-Health-scaled Blast to the entered same-profile neighbors, using the Wiki's linear falloff and rank radius; line of sight is assumed. Starting target Health stands in for Max Health; custom Steel Path target Health is divided by 2.5 first. The explosion cannot crit or apply status. Shields, Overguard, neighbor depletion, chained kills, Scaling, finite TTK, and 5s Avg DPS are excluded. <a href="https://wiki.warframe.com/w/Acid_Shells" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">WARFRAME Wiki: Acid Shells</a></InfoHint></p>
                </div>
            )}
            {weapon && ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name) && (
                <div className="mb-2 w-full space-y-2 rounded-lg border border-amber-900/60 bg-amber-950/20 p-2.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                        <label htmlFor="planner-thermomagnetic-shells-neighbor-count" className="text-[10px] text-[color:var(--wf-text)]">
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
                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                        />
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                        <label htmlFor="planner-thermomagnetic-shells-mean-distance" className="text-[10px] text-[color:var(--wf-text)]">
                            Mean center distance (m)
                        </label>
                        <input
                            id="planner-thermomagnetic-shells-mean-distance"
                            aria-label="Thermagnetic Shells neighbors' mean center distance in meters"
                            type="number"
                            min={0}
                            max={6}
                            step={0.1}
                            value={nearbyThermomagneticShellsAverageDistanceMeters}
                            onChange={(event) => setNearbyThermomagneticShellsAverageDistanceMeters(Math.max(0, Math.min(6, Number(event.target.value) || 0)))}
                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                        />
                    </div>
                    <p className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">Burst group explosion estimate only <InfoHint label="Thermagnetic Shells group estimate details">Burst adds one on-death explosion only when the expected direct Detron Normal Attack hit kills a fresh, health-only primary. It applies the selected rank's Magnetic and Max-Health Blast damage to the entered same-profile neighbors with linear 100%–0% falloff; line of sight is assumed. Starting target Health stands in for Max Health, with Steel Path Health divided by 2.5. Neighbor depletion and explosion kills do not chain. Shields, Overguard, Scaling, finite TTK, and 5s Avg DPS are excluded. <a href="https://wiki.warframe.com/w/Thermagnetic_Shells" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">WARFRAME Wiki: Thermagnetic Shells</a></InfoHint></p>
                </div>
            )}
            {weapon?.tags.includes("BEAM") &&
                activeCalcWeapon?.selectedAttackName === "Normal Attack" &&
                activeCalcWeapon.selectedAttackIsAreaDamage === false && (
                <div className="mb-2 w-full space-y-2 rounded-lg border border-amber-900/60 bg-amber-950/20 p-2.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                        <label htmlFor="planner-combustion-beam-neighbor-count" className="text-[10px] text-[color:var(--wf-text)]">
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
                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                        />
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                        <label htmlFor="planner-combustion-beam-mean-distance" className="text-[10px] text-[color:var(--wf-text)]">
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
                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                        />
                    </div>
                    <p className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">Burst group explosion estimate only <InfoHint label="Combustion Beam group estimate details">Burst scores one Combustion Beam explosion per Normal Attack event only when the expected direct hit kills a fresh, health-only primary. The entered group uses the selected rank's 3–18m radius and linear 100%–0% falloff; line of sight is assumed. The separate Blast hit uses faction damage bonuses only and has no crit or status chance. The Wiki's short death delay is treated as immediate. Shields, Overguard, neighbor depletion, recursive kills, Scaling, finite TTK, and 5s Avg DPS are excluded. <a href="https://wiki.warframe.com/w/Combustion_Beam" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">WARFRAME Wiki: Combustion Beam</a></InfoHint></p>
                </div>
            )}
            {factionOn && (
                <div className="w-full space-y-2">
                    <label className="block space-y-1 text-[10px] text-[color:var(--wf-text-muted)]">
                        <span className="block">Named enemy target</span>
                        <select
                            aria-label="Named enemy target"
                            value={selectedEnemyProfileId}
                            onChange={(event) => selectEnemyProfile(event.target.value)}
                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text-strong)]"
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
                                    faction === f.value ? "bg-[color:var(--wf-warning-soft)] border-[color:var(--wf-warning)] text-[color:var(--wf-warning)]" : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)]"].join(" ")}>
                                {f.label}
                            </button>
                        ))}
                    </div>
                    <div className="space-y-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2.5">
                        <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text)]">
                                <label htmlFor="planner-headshot-rate">Headshot hit share</label>
                                <InfoHint label="Headshot and weakpoint details">Tenno-Hub fills the selected target's headshot multiplier and critical-headshot rule from the WARFRAME Wiki; this control is only your estimated headshot share. Area/radial attacks do not headshot. General faction values are typical estimates, while a named enemy uses its listed hit location. Weak-point damage and Critical Chance bonuses apply to the configured headshot share only when the selected profile marks its head as a weak point; non-head weakpoints are not modeled. Sources: <a href="https://wiki.warframe.com/w/Enemy_Body_Parts" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Enemy Body Parts</a>, <a href="https://wiki.warframe.com/w/Damage/Calculation" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Damage Calculation</a>, <a href="https://wiki.warframe.com/w/Critical_Multiplier" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Critical Multiplier</a>, <a href="https://wiki.warframe.com/w/Meticulous_Aim" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Meticulous Aim</a>.</InfoHint>
                            </div>
                            <span className="font-mono text-[10px] text-[color:var(--wf-text)]">{headshotRatePercent}%</span>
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
                        <p className="text-[10px] text-[color:var(--wf-text-muted)]">Applies only to direct headshot-capable hits.</p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-[11px] text-[color:var(--wf-text)]">
                        <input type="checkbox" checked={useCustomTargetStats} onChange={(event) => { setUseCustomTargetStats(event.target.checked); setSelectedEnemyProfileId(""); if (!event.target.checked) { setIsEximus(false); setBossBlastStackCap(false); setIsSteelPath(false); setNearbyEnemyCount(0); setNearbyGasOuterEnemyCount(0); setNearbyBlastEnemyCount(0); } }} />
                        Use custom target stats
                    </label>
                    {useCustomTargetStats && (
                        <div className="space-y-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2.5">
                            {selectedEnemyProfile && (
                                <p className="text-[10px] leading-relaxed text-[color:var(--wf-text-muted)]">
                                    {selectedEnemyProfile.notes}{" "}
                                    <a href={selectedEnemyProfile.sourceUrl} target="_blank" rel="noreferrer" className="text-sky-400 underline underline-offset-2">Wiki source</a>
                                </p>
                            )}
                            <p className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">Mean-field finite encounter &amp; collateral model <InfoHint label="Finite encounter model details">The finite expected-value encounter tracks Heat's armor-strip timeline, duration-scaled Blast fuses/caps, and Viral, Corrosive, Magnetic, Cold, and Puncture effects between attacks. Direct hits apply the 0.1 s enemy Shield Gate using the selected hit mode; scheduled status ticks remain ungated. Blast radial and Electricity/Gas ticks to configured same-profile neighbors are reported separately from primary TTK; Gas ticks continue after the host dies. Gas radius grows by 0.3m per active proc from its 3m base, capped at 6m. For neighbors entered in the 3–6m annulus, coverage assumes a uniform area distribution; exact positions are not simulated. Neighbor status histories, direct hits, and chained deaths are not modeled. Fractional proc rolls and random outcomes remain mean-field estimates; natural Shield regeneration, external Shield restoration, boss attenuation, and projectile travel are not modeled. The optimizer uses a separate fast scoring proxy. <a href="https://wiki.warframe.com/w/Damage/Gas_Damage" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">WARFRAME Wiki: Gas</a></InfoHint></p>
                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                <label htmlFor="planner-nearby-enemies" className="text-[10px] text-[color:var(--wf-text-muted)]">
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
                                    className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                                />
                            </div>
                            <p className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">Inside 3m Electricity &amp; base Gas radius <InfoHint label="Inner 0-3m neighbor details">These neighbors remain inside the fixed 3m Electricity range and base Gas radius. Vile Discharge explosions also use this band; their average falloff assumes uniform area and a linear curve. Exact positions are not modeled.</InfoHint></p>
                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                <label htmlFor="planner-nearby-gas-outer-enemies" className="text-[10px] text-[color:var(--wf-text-muted)]">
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
                                    className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                                />
                            </div>
                            <p className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">Reached as Gas stacks grow radius <InfoHint label="Outer 3-6m annulus details">Gas reaches the outer ring as active stacks grow the cloud radius. Vile Discharge also uses this band, with area-uniform linear falloff to an estimated 20% at 6m. Finite Gas ticks use current expected stacks; optimizer scoring uses its steady-state radius. Exact positions and the Vile falloff curve are not modeled.</InfoHint></p>
                            <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-end gap-2">
                                <label htmlFor="planner-nearby-blast-enemies" className="text-[10px] text-[color:var(--wf-text-muted)]">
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
                                    className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                                />
                            </div>
                            <p className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">Collateral reported separately from primary TTK <InfoHint label="Blast 5m neighbor details">The optimizer estimates cap-triggered radial damage from proc arrivals during the fuse and on-death radial damage from the primary target's modeled kill time and expected active stacks. Cap resets are included as an expected stack-count remainder. The finite encounter reports cap and on-death radial hits to these same-profile targets separately; collateral does not change primary TTK. Neighbor status histories and chained deaths are not simulated. <a href="https://wiki.warframe.com/w/Damage/Blast_Damage" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">WARFRAME Wiki: Blast</a>. Set 0 to ignore Blast collateral.</InfoHint></p>
                            <div className="flex items-center gap-1.5">
                                <label className="inline-flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
                                    <input
                                        type="checkbox"
                                        checked={bossBlastStackCap}
                                        onChange={(event) => setBossBlastStackCap(event.target.checked)}
                                    />
                                    Apply boss Blast cap (4 stacks)
                                </label>
                                <InfoHint label="Boss Blast threshold details">Current Damage/Calculation rules use a four-stack Blast detonation threshold for bosses. This sets only that threshold; boss attenuation and other boss-specific defenses are not modeled. <a href="https://wiki.warframe.com/w/Damage/Calculation" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Wiki source</a></InfoHint>
                            </div>
                            {bossBlastStackCap && <p className="text-[10px] text-[color:var(--wf-text-muted)]">Four-stack boss threshold active.</p>}
                            <div className="flex items-center gap-1.5">
                                <label className="inline-flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
                                    <input
                                        type="checkbox"
                                        checked={punctureVipStackCap}
                                        onChange={(event) => setPunctureVipStackCap(event.target.checked)}
                                    />
                                    Model an Overguarded VIP (Puncture cap: 3 stacks)
                                </label>
                                <InfoHint label="VIP Puncture cap details">Applies the Wiki's three-stack Puncture limit to this target and its derived Puncture critical-chance support. Select this only for a VIP enemy with Overguard; the planner does not infer VIP identity or model boss-specific attenuation. <a href="https://wiki.warframe.com/w/Overguard" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Wiki source</a></InfoHint>
                            </div>
                            {punctureVipStackCap && <p className="text-[10px] text-[color:var(--wf-text-muted)]">Three-stack VIP Puncture cap active.</p>}
                            <div className="flex items-center gap-1.5">
                                <label className="inline-flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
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
                                <InfoHint label="Eximus Overguard details">Uses current Eximus Health/Shield adjustments, standard Armor scaling, and level-scaled base Overguard {EXIMUS_BASE_OVERGUARD}. Radiation statuses can be applied while Overguard is active, but their effects are suppressed until the pool breaks; Cold caps at four stacks, and Blast keeps its normal ten-stack detonation threshold. Special Eximus, squad, and boss modifiers remain unsupported. <a href="https://wiki.warframe.com/w/Overguard" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Wiki source</a></InfoHint>
                            </div>
                            {isEximus && <p className="text-[10px] text-[color:var(--wf-text-muted)]">Eximus Overguard &amp; 4-stack Cold cap active.</p>}
                            <div className="flex items-center gap-1.5">
                                <label className="inline-flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
                                    <input
                                        type="checkbox"
                                        checked={isSteelPath}
                                        disabled={!scaleCustomTargetByLevel}
                                        onChange={(event) => setIsSteelPath(event.target.checked)}
                                    />
                                    Apply Steel Path modifiers (+100 levels, 2.5× Health/Shields)
                                </label>
                                <InfoHint label="Steel Path scaling details">Uses the entered current mission level plus 100, then applies 2.5× Health and Shields. Armor uses the resulting level curve without a separate Steel Path multiplier. Archwing, Railjack, Duviri, squad scaling, and special-unit exceptions are not modeled. <a href="https://wiki.warframe.com/w/Steel_Path" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Wiki source</a></InfoHint>
                            </div>
                            {isSteelPath && <p className="text-[10px] text-[color:var(--wf-text-muted)]">+100 levels · 2.5× Health and Shields.</p>}
                            <label className="inline-flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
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
                                    <label className="space-y-1 text-[10px] text-[color:var(--wf-text-muted)]">
                                        <span className="block">Scaling family</span>
                                        <select
                                            value={enemyScalingFaction}
                                            onChange={(event) => { setEnemyScalingFaction(event.target.value as EnemyScalingFaction); setSelectedEnemyProfileId(""); }}
                                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text-strong)]"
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
                                        <label key={label} className="space-y-1 text-[10px] text-[color:var(--wf-text-muted)]">
                                            <span className="block">{label}</span>
                                            <input
                                                type="number"
                                                min={1}
                                                max={9999}
                                                step={1}
                                                value={value}
                                                onChange={(event) => { setter(Math.max(1, Math.min(9999, Math.floor(Number(event.target.value) || 1)))); setSelectedEnemyProfileId(""); }}
                                                className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)]"
                                            />
                                        </label>
                                    ))}
                                </div>
                            )}
                            <p className="text-[10px] leading-relaxed text-[color:var(--wf-text-dim)]">
                                {scaleCustomTargetByLevel
                                    ? "Enter base Health, Shields, and Armor. Standard faction level curves and the separate Overguard curve produce current values. Eximus adjustments apply only when selected; Steel Path can be added above."
                                    : "Enter current Health, Shields, Overguard, and Armor values."}
                            </p>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                {(["health", "shields", "overguard", "armor"] as const).map((key) => (
                                    <label key={key} className="space-y-1 text-[10px] text-[color:var(--wf-text-muted)]">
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
                                            className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 font-mono text-xs text-[color:var(--wf-text-strong)] outline-none focus:border-sky-500"
                                        />
                                    </label>
                                ))}
                            </div>
                            {scaleCustomTargetByLevel && (
                                <div className="font-mono text-[10px] text-[color:var(--wf-text-dim)]">
                                    Scaled current values: Health {Math.round(resolvedCustomTargetStats.health)}, Shields {Math.round(resolvedCustomTargetStats.shields)}, Overguard {Math.round(resolvedCustomTargetStats.overguard)}, Armor {Math.round(resolvedCustomTargetStats.armor)}
                                </div>
                            )}
                            <label className="inline-flex items-center gap-2 text-[10px] text-[color:var(--wf-text-muted)]">
                                <input
                                    type="checkbox"
                                    checked={customToxinBypassesShields}
                                    onChange={(event) => { setCustomToxinBypassesShields(event.target.checked); setSelectedEnemyProfileId(""); }}
                                />
                                Toxin bypasses Shields (turn off for Hounds or Treasurers)
                            </label>
                            <div className="space-y-1">
                                <label className="block space-y-1 text-[10px] text-[color:var(--wf-text-muted)]">
                                    <span>Hit behavior during enemy Shield Gate</span>
                                    <select
                                        aria-label="Hit behavior during enemy Shield Gate"
                                        value={enemyShieldGateHitMode}
                                        onChange={(event) => setEnemyShieldGateHitMode(event.target.value as typeof enemyShieldGateHitMode)}
                                        className="w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text-strong)]"
                                    >
                                        <option value="body">Body hit: 5% direct Health damage</option>
                                        <option value="weakspot">Weakspot: bypass gate</option>
                                        <option value="blockedArea">Slam/AoE: direct hit blocked</option>
                                    </select>
                                </label>
                                <div className="flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">
                                    <span>0.1 s gate after Shield break</span>
                                    <InfoHint label="Enemy Shield Gate details">Enemy Gates last 0.1 s after Shields break. This selection applies to each direct attack in the finite encounter and direct-hit sequence; status ticks stay ungated. Shield regeneration and weapon-specific weakspot eligibility are not inferred. <a href="https://wiki.warframe.com/w/Shield#Shield_Gating" target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Wiki source</a></InfoHint>
                                </div>
                            </div>
                            <div>
                                <div className="mb-1 text-[10px] text-[color:var(--wf-text-dim)]">Status immunities</div>
                                <div className="flex flex-wrap gap-x-3 gap-y-1">
                                    {STATUS_DAMAGE_TYPES.map((type) => (
                                        <label key={type} className="inline-flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">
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
    );
}
