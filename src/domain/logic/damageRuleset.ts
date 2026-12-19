/**
 * Versioned facts used by the Damage 3.0 calculator and optimizer.
 *
 * The Cold Damage and Nira's Set pages were checked on 2026-11-17. The Fire Rate, Trigger Type, Cannonade Mods, Tau Damage, Status Chance, Galvanized Aptitude, Galvanized Savvy, and Galvanized Shot pages were checked on 2026-11-16. The Condition Overload, Galvanized status-count, Status Effect, Lifted, Knockdown, stance, Tennokai, Sentient Surge, Ocucor, Proton Jet, and Proton Snap pages were checked on 2026-11-15. The Impact, Puncture, melee Slam Damage, Korumm, Galvanized Steel, and Heavy Attack pages were checked on 2026-11-14. The official patch
 * index, Melee Combo page, Amanata Pressure page, and Hotfix 44.1.4 were checked on
 * 2026-11-13; broader mechanics pages and formulas were reviewed on 2026-11-10–11.
 * Damage quantization follows the
 * current Damage/Calculation and Damage Quantization pages; encounter and weapon-
 * specific details that remain approximate are recorded rather than inferred.
 */
export const DAMAGE_RULESET = Object.freeze({
    id: "damage-3.0",
    lastVerified: "2026-11-17",
    gameUpdate: "Update 36.0 onward; checked through Update 44.1.4.1",
    sources: Object.freeze({
        damage: "https://wiki.warframe.com/w/Damage/Calculation",
        quantization: "https://wiki.warframe.com/w/Damage_Quantization",
        meleeStance: "https://wiki.warframe.com/w/Stance#Comparison",
        burningHate: "https://wiki.warframe.com/w/Burning_Hate",
        meleeCombo: "https://wiki.warframe.com/w/Melee_Combo",
        amanataPressure: "https://wiki.warframe.com/w/Amanata_Pressure",
        hotfix4414: "https://www.warframe.com/en/patch-notes/pc/44-1-4",
        pcPatchIndex: "https://www.warframe.com/en/patch-notes/pc",
        heavyAttack: "https://wiki.warframe.com/w/Heavy_Attack",
        galvanizedSteel: "https://wiki.warframe.com/w/Galvanized_Steel",
        galvanizedAptitude: "https://wiki.warframe.com/w/Galvanized_Aptitude",
        galvanizedSavvy: "https://wiki.warframe.com/w/Galvanized_Savvy",
        galvanizedShot: "https://wiki.warframe.com/w/Galvanized_Shot",
        tauDamage: "https://wiki.warframe.com/w/Damage/Tau_Damage",
        conditionOverload: "https://wiki.warframe.com/w/Condition_Overload",
        enduringAffliction: "https://wiki.warframe.com/w/Enduring_Affliction",
        lifted: "https://wiki.warframe.com/w/Lifted",
        knockdown: "https://wiki.warframe.com/w/Knockdown",
        bloodRush: "https://wiki.warframe.com/w/Blood_Rush",
        weepingWounds: "https://wiki.warframe.com/w/Weeping_Wounds",
        fireRate: "https://wiki.warframe.com/w/Fire_Rate",
        triggerType: "https://wiki.warframe.com/w/Trigger_Type",
        cannonade: "https://wiki.warframe.com/w/Cannonade_Mods",
        ammoEfficiency: "https://wiki.warframe.com/w/Ammo#Ammo_Efficiency",
        heat: "https://wiki.warframe.com/w/Damage/Heat_Damage",
        impact: "https://wiki.warframe.com/w/Damage/Impact_Damage",
        shatteringImpact: "https://wiki.warframe.com/w/Shattering_Impact",
        seismicWave: "https://wiki.warframe.com/w/Seismic_Wave",
        korumm: "https://wiki.warframe.com/w/Korumm",
        sentientSurge: "https://wiki.warframe.com/w/Sentient_Surge",
        ocucor: "https://wiki.warframe.com/w/Ocucor",
        protonJet: "https://wiki.warframe.com/w/Proton_Jet",
        protonSnap: "https://wiki.warframe.com/w/Proton_Snap",
        motusSetup: "https://wiki.warframe.com/w/Motus_Setup",
        melee: "https://wiki.warframe.com/w/Melee",
        setMods: "https://wiki.warframe.com/w/Set_Mods",
        niraSet: "https://wiki.warframe.com/w/Nira%27s_Set",
        sacrificialSteel: "https://wiki.warframe.com/w/Sacrificial_Steel",
        sacrificialPressure: "https://wiki.warframe.com/w/Sacrificial_Pressure",
        factionDamageBonus: "https://wiki.warframe.com/w/Faction_Damage_Bonus",
        meleeUpdate35: "https://wiki.warframe.com/w/Update_35",
        tennokai: "https://wiki.warframe.com/w/Melee#Tennokai",
        tennokaiMods: "https://wiki.warframe.com/w/Tennokai_Mods",
        truthsFlame: "https://wiki.warframe.com/w/Truth%27s_Flame",
        puncture: "https://wiki.warframe.com/w/Damage/Puncture_Damage",
        cold: "https://wiki.warframe.com/w/Damage/Cold_Damage",
        status: "https://wiki.warframe.com/w/Status_Effect",
        statusChance: "https://wiki.warframe.com/w/Status_Chance",
        damageOverTime: "https://wiki.warframe.com/w/Damage_over_Time",
        blast: "https://wiki.warframe.com/w/Damage/Blast_Damage",
        magnetic: "https://wiki.warframe.com/w/Damage/Magnetic_Damage",
        armor: "https://wiki.warframe.com/w/Armor",
        shield: "https://wiki.warframe.com/w/Shield",
        enemyShieldGate: "https://wiki.warframe.com/w/Shield#Shield_Gating",
        overguard: "https://wiki.warframe.com/w/Overguard",
        critical: "https://wiki.warframe.com/w/Critical_Hit",
        criticalDamage: "https://wiki.warframe.com/w/Critical_Damage",
        rangeAdvantage: "https://wiki.warframe.com/w/Range_Advantage",
        damageTypeModifiers: "https://wiki.warframe.com/w/Damage_Type_Modifier",
        springLoadedBroadhead: "https://wiki.warframe.com/w/Spring-Loaded_Broadhead",
        damagePassives: "https://wiki.warframe.com/w/Passives",
        enemyLevelScaling: "https://wiki.warframe.com/w/Enemy_Level_Scaling",
        eximus: "https://wiki.warframe.com/w/Eximus",
        update36: "https://www.warframe.com/en/patch-notes/psn/36-0-0",
        update40: "https://www.warframe.com/en/patch-notes/pc/40-0-2",
        update43: "https://www.warframe.com/en/patch-notes/pc/43-0-0",
    }),
    knownLimitations: Object.freeze([
        "The two-piece Sacrificial set is applied when both canonical Sacrificial mods are selected on the active melee weapon: each mod's listed damage, critical chance (including its Heavy Attack amount), and Sentient faction bonus is scaled by 25%. Sentients is normalized to the planner's Sentient faction key. Set pieces on a different inactive weapon and individual combat history are outside this selected-weapon model.",
        "Ranged fire-rate calculations apply the Wiki's 10-round/s cap to Semi-Auto trigger pulls and ignore positive and negative Fire Rate modifiers while a compatible Cannonade mod is equipped. Semi/Duplex rates assume perfect manual cadence; steady-state Auto-Spool DPS uses the Wiki's fully spooled Arsenal rate, while finite TTK applies source-backed rate-only ramps to selected Gorgon, Soma, Supra, Tenora, Aksomati, Cestra, Coda Bubonico, Grattler, Phaedra, and Imperator Vandal attack rows. Those sequences start with an immediate first hit and assume a spool reset after an empty magazine. Wiki-confirmed Auto-Spool attacks without a complete supported cadence are explicitly marked, and the finite attack sequence / Expected TTK optimizer is withheld for those rows instead of assuming full rate from the first shot. Variable pellet, per-pellet Status Chance, ammo-cost, and rate ramps are modeled for Kohmak, Twin Kohmak, and Kuva Kohm; their intermediate ammo costs are linearly inferred from Wiki endpoint costs and fractional ammo carries between shots. Standard Kohm finite timing remains unavailable because its current Wiki page omits complete starting-rate and per-shot cadence data. Spool retention between trigger bursts, recoil/accuracy changes, and misses remain unmodeled. Held assumes the source fire rate represents damage ticks.",
        "Wiki-listed Held beam attacks start below full damage and ramp while the same target remains in contact; current direct-beam rows use the sourced weapon-specific starting multiplier (20% for the general default) and 0.6s ramp / 0.8s idle delay / 2s decay, with Basmu's 0.5s ramp handled separately. The ramp scales damage values only; Status Chance, beam range, changing aim, chain geometry, and additional targets are not inferred. Component rows such as reload grenades, cubes, radial blasts, and charged projectiles do not inherit the beam ramp from the weapon's top-level trigger. Onos's Incarnon beam-to-release sequence remains reference-only because its Radiation tick progression and 50-round Heat release are not represented.",
        "Quanta, Quanta Vandal, and Tenet Quanta score one Semi cube as an immediate direct hit plus its linked 0.5m contact explosion against the same target; projectile travel, parked cubes, other targets, and the separate 6m blast from shooting a deployed cube are excluded. Catabolyst and Coda Catabolyst reload-grenade rows remain reference-only because manual reload and magazine state are not modeled; the Coda's three-grenade spread also has unknown single-target overlap.",
        "Primary elemental mods resolve in weapon mod-slot order; repeated types remain at their first slot, conditional effects retain their source mod slot, and innate primary elements append in Heat/Cold/Electricity/Toxin order. Slot-order results are covered by independent fixtures but not in-game telemetry.",
        "The Wiki confirms non-elemental bonuses multiply final quantized values without changing damage composition; the current implementation uses an algebraically equivalent shared-scale application for uniform base-damage bonuses. This equivalence has direct tests but has not been independently compared with in-game telemetry.",
        "Galvanized Aptitude, Savvy, and Shot and source-defined intrinsic per-status damage bonuses affect direct hits, not radial AoE. The damage model suppresses these bonuses on attack rows marked AoE by the source or a Wiki-verified attack override; attack rows without either classification remain uncertain. The finite encounter estimates direct Galvanized damage from statuses applied by earlier multishot instances in the same trigger, never on the projectile that applies a status. It also projects expected Tau stacks between sequential projectile instances so later ordinary status rolls can receive Tau's Status Chance vulnerability; this is an inference from the Wiki's subsequent-attack wording and sequential multishot rule, not a sampled proc history. Selected kill-stack progression remains unmodeled.",
        "Condition Overload counts damage-type statuses including Tau plus Microwave, Lifted, and Knockdown; Galvanized Aptitude/Savvy/Shot count Microwave, Lifted, and Knockdown but their current Wiki lists exclude Tau. Cedo's intrinsic per-unique-status passive uses the broader CO-style status count, including Tau. Lifted and Knockdown cannot coexist. Named external status inputs are deduplicated against weapon-generated states and applied to the applicable bonus counts; they are assumed maintained for the encounter and do not simulate their other effects. Weapon-generated Knockdown/Lifted triggers and a universal Knockdown expiry remain unsupported.",
        "Enduring Affliction adds its rank-scaled Status Chance bonus additively with other Status Chance bonuses only while the target is Lifted. This requires an explicitly selected Lifted target status; the model does not assume the condition from Fully Stacked and does not simulate Lifted duration or renewal.",
        "The current DoT path applies the documented binary32 tick accumulator and faction double-dip order; average crit seeds, forced-proc grouping, and encounter-time stack state remain approximations. The finite encounter models same-source Heat stack accumulation, shared tick cadence, duration refresh, and armor-strip ramp/recovery. A configured initial external Heat source supplies its inherited Heat/faction bonuses to later Heat DoTs while active, using expected-value source probabilities; the external source's own damage and armor-strip history and later independent source histories are not modeled. The current Wiki labels Heat Inherit a community mechanic and marks that section in progress. Simultaneous Electricity ticks share a pulse while retaining separate timers. Configured 0–3m same-profile neighbors receive Electricity/Gas ticks through their own evolving pools; a separate Gas 3–6m annulus count uses active-stack cloud radius and area-uniform expected coverage. Gas ticks continue after the host dies, and replacement at the ten-stack cap cancels/reduces the oldest cloud's pending tick damage. Exact neighbor positions, neighbor statuses, chain geometry, and changing neighbor populations are not modeled. Per-attack forced-proc counts are source-annotated for Glaive Prime and Pathocyst variants, but coverage across other weapons and melee stances remains incomplete. Blast records an expected pre-defense hit value H and applies each stack's max(1, 0.3H) payout to the afflicted target at expiry or cap. At cap and primary-target death it also applies the separate 3×sum(H) radial to configured Blast neighbors through their defenses. Optimizer crowd scoring uses configured 0–3m Electric/Gas neighbors, area-uniform outer-ring Gas coverage from the steady-state radius, and estimates Blast cap-radial value with a Poisson arrival proxy; it does not score death-triggered Blast value or evolve neighbor pools.",
        "Burning Hate applies its rank-scaled, permanent target-side Status Damage vulnerability after Hate damages a Heat-afflicted enemy. The finite encounter advances activation after each Hate damage event, snapshots the multiplier when each status proc is applied, and does not retroactively amplify earlier proc ticks; expected trigger probabilities and starting external Heat presence use a mean-field model. External Heat's own tick history and armor-strip contribution are not simulated, and status histories on nearby enemies do not inherit the vulnerability.",
        "Puncture lasts 10 seconds with five stacks on ordinary targets: it reduces enemy outgoing attack damage by 40% at one stack and 10 percentage points per additional stack up to 80%. The status panel displays the mean-field outgoing-damage reduction, but the planner does not simulate enemy attacks or score this defensive value. Its offensive support grants +5 percentage points of critical chance to incoming weapon hits per stack up to +25%, additive after mods, but not to Area-of-Effect damage or Warframe abilities. The damage model uses expected Puncture stacks for weapon attack rows; rows marked as AoE by the source or a Wiki-verified override are excluded, while unclassified rows remain uncertain. For an Overguarded VIP, the user can select the Wiki-documented three-stack cap in custom target settings; VIP identity is not inferred automatically.",
        "Impact status lasts 6 seconds and stacks to five; repeat procs extend its stagger. Ospreys, bosses, and Tenno are immune to that stagger. On heavy Mercy-eligible units, each stack raises the Mercy health threshold by 8 percentage points to +40%; Corpus/Eximus with all Shields removed can be eligible at 100% Health. The panel reports only the expected threshold bonus: target eligibility, stagger immunity, shield state, and Mercy outcomes are not modeled, and this utility is not scored by the optimizer.",
        "Shattering Impact removes 1–6 flat base Armor per qualifying melee hit with nonzero Damage 3.0-quantized Impact damage; it does not require an Impact status proc and applies before percentage Heat/Corrosive strips. Expected multishot is used as a mean-field number of hits, and normal level scaling/caps apply before the persistent base-Armor reduction. Charged/heavy Glaive throws are excluded. Melee Duplicate's critical-hit doubling and Archon/commandeered Prime immunity exceptions are not modeled.",
        "Seismic Wave adds its rank-scaled 50–200% Slam Damage category, multiplicative with other melee damage bonuses, for catalog rows named Slam Attack, Heavy Slam Attack, or a slam attack performed by a stance combo. The multiplier scales quantization and status seeds. Korumm's Tactical Combo Slam hit is verified to benefit, but the complete multi-hit combo and its special restrictions on other mods/conditional effects are not modeled; other stance-combo rows are treated as ordinary selected attacks. Nira's Set adds +150% Slam Damage per distinct set piece, up to +450% for three pieces; it is additive with Seismic Wave and only applies to selected melee slam attacks. The model counts selected Nira whip mods and accepts up to two additional distinct Nira pieces on the Warframe. Slam attacks absent from the catalog, falloff, radius/geometry, Riven Slam Damage, and weapon-specific Slam effects are not modeled.",
        "The finite encounter and direct-hit sequence start a 0.1s enemy Shield Gate after Shields reach zero: direct body hits send 5% of Health damage through, weakspot hits bypass the gate, and the selected slam/AoE mode blocks direct damage. Scheduled status damage remains ungated. Both estimates assume the user-selected hit mode applies to every event and do not regenerate enemy Shields; the one-hit calculation and optimizer score do not simulate the gate.",
        "The current Magnetic Status Effect suppresses natural enemy Shield regeneration for six seconds; external Shield restoration can bypass that penalty. The encounter models no natural Shield recharge or external Shield restoration because enemy delay and recharge rates depend on target-level state and the available Wiki description does not provide a universal formula.",
        "Magnetic's forced Electricity proc is modeled on a Shield/Overguard break using the active mean-field Magnetic stacks, starting pool maximum, a six-second tick schedule, Status Damage and faction double-dips, and ordinary Electricity mods. Same-hit Magnetic application timing and random status timing are not represented.",
        "Ordinary Ammo Efficiency bonuses are additive to a 75% cap; the calculator uses accumulated fractional ammo for positive efficiency and ignores those bonuses in transformed Incarnon form. Perigale and Perigale Prime's Gale Force is modeled as maintained infinite ammo only in Fully stacked or Custom scenarios with at least one external stack; it suppresses reloads and first-shot Chamber bonuses. Its headshot/kill activation, four-second refresh timing, and uptime are not simulated, so Initial and Realistic scenarios leave it inactive. Aiming effects use the documented 75% uptime assumption; airborne effects default inactive unless the user selects a fully stacked/custom conditional state because a general airborne uptime is not defined. Energized Munitions' multiplicative stacking, Infinite Ammo abilities, external ability state, and other weapon-specific ammo exceptions are not modeled or telemetry-verified.",
        "Sentient Surge uses each catalog rank's Wiki-backed additive Critical Chance and Status Chance bonus per active Ocucor tendril, capped at four. Initial uses zero, Fully stacked uses four, Custom uses the entered stack count capped at four, and Realistic uses a 70%-of-cap heuristic (2.8 tendrils) held static; kill cadence, magazine consumption, and reload/empty resets are not simulated. The rank-scaled kill refill draws from reserve ammo rather than generating ammo and is shown in the math trace but excluded from the single-target damage score. Extra tendril beams, their follow-on target damage, and multi-target kill chains are not simulated.",
        "Proton Jet's rank-scaled Critical Chance and Status Chance, and Proton Snap's conditional Toxin plus flat additive Status Chance, use their Wiki values. Both are inactive in Initial and Realistic because wall-latch duration is not inferred; Fully stacked or Custom can assume the state active. Proton Snap requires a two-second latch and its selected-rank duration; the planner holds the selected state static and does not simulate latch cadence or buff expiry. Toxin follows Proton Snap's mod-slot order and can change elemental combinations when the latch state activates.",
        "Motus Setup adds rank-scaled Critical Chance and Status Chance (25%, 50%, 75%, or 100%) after landing from a Double or Bullet Jump for 1–4 seconds. Initial and Realistic leave it inactive because jump cadence is player-controlled; Fully stacked or Custom can optimize against a static active snapshot. Double or Bullet Jumps refresh the buff while active, but activation, expiration, and refresh timing are not simulated.",
        "Spring-Loaded Broadhead uses the Wiki's +40% damage and rank-specific target-distance thresholds (45, 39, 33, 27, 21, or 15m). The target distance is a scenario input; the condition activates only when distance is strictly greater than the selected-rank threshold. Its bonus is applied after Damage 3.0 quantization to one projectile per attack, leaving status weights unchanged; its one-projectile share contributes to DoT seeds once, with no second faction-style tick multiplier. Distance and projectile outcomes are held static/mean-field in the optimizer and finite encounter.",
        "Range Advantage uses the Wiki's rank-scaled +50% to +300% additive Damage only when no enemy is within 10m. The planner uses the selected target distance and assumes that target is the only modeled nearby enemy; additional enemy positions inside 10m are not simulated.",
        "Enemy level-scaling helpers model standard faction curves only; special boss, Steel Path, squad-size, and target-specific exceptions require explicit profiles.",
        "The optional standard Eximus target applies current Eximus base Health/Shield adjustments, standard armor level scaling, base 12 Overguard scaling, Radiation applications while its effects are suppressed under Overguard, and a four-stack Cold limit while Overguard remains. Blast retains its normal ten-stack detonation threshold. It does not model special-unit Eximus variants or evolving post-Overguard Radiation effects.",
        "The finite encounter applies Cold's three-second freeze at ten stacks and restores three residual stacks afterward. The Wiki does not specify the residual stacks' remaining timers, so they are assigned one fresh Cold duration; fractional mean-field applications approximate when the ten-stack threshold is crossed.",
        "Blood Rush and Weeping Wounds scale from their parsed bonus per combo tier above 1x. The user enters the assumed tier; Initial state derives it from Initial Combo mods and supported innate weapon passives. Standard weapons cap at 12x, Dex Nikana uses 11 points per tier and caps at 11x, and Venka Prime caps at 13x. Normal melee attacks do not receive the combo damage multiplier. Selected heavy-attack rows apply the active tier after Damage 3.0 channel quantization. Direct-hit TTK steps repeated Heavy Attacks through Heavy Attack Efficiency retention and restores Initial Combo at 40 points per second, capped at its starting Initial Combo value; combo-scaled critical chance is recomputed per tier. This direct-only path does not add combo from hits, model Tennokai, stance sequences, heavy-attack wind-up, or natural combo decay. DPS, the finite status encounter, and optimizer scoring still hold the selected starting tier across scored hits.",
        "Melee mods marked x2 for Heavy Attacks add their ordinary critical chance on selected heavy-attack rows only. Galvanized Steel's +110% is therefore +110% on ordinary attacks and +220% total on heavy attacks. Glaive heavy-attack critical bonuses are restricted to radial/explosion rows because the Wiki excludes direct throws.",
        "Galvanized Reflex's On Melee Kill effect adds 20 Initial Combo per stack for 20s, up to four stacks. The selected conditional state applies this bonus to the modeled starting combo; the Realistic state uses the shared 60% kill uptime and 70% stack-cap heuristic (33.6 points at the four-stack maximum), not a target-specific kill history. The finite status encounter and optimizer still hold that starting combo tier across attacks.",
        "Amanata Pressure contributes one uniformly distributed expected proc across Impact, Puncture, Slash, Heat, Cold, Electricity, Toxin, Blast, Radiation, Gas, Magnetic, Viral, and Corrosive on selected heavy-attack rows at 8x combo or higher. Its combo threshold and one-proc distribution are modeled for the primary target. DPS, optimizer scoring, and finite status encounters keep that starting tier static across repeated hits; status histories on other enemies hit by the heavy slam are not evolved.",
        "The optional melee stance-average DPS estimate uses the selected stance's Wiki Neutral-combo direct and forced-Slash multipliers and approximate timing; 58 currently cataloged stance mods have source rows. Direct combo damage uses the modded quantized hit; forced Slash uses the current Bleed tick seed (base-damage effects, crit, faction, and Status Damage) without physical or elemental damage mods, then applies the Wiki-weighted hits and duration-adjusted ticks. The Wiki warns its comparison formula omits stance physical-damage bonuses. Stance hit sequences beyond Neutral, combo generation and decay, target defenses, and status history are excluded; the optimizer's Burst/Sustained objectives remain attack-rate proxies for melee.",
        "Tennokai mods unlock opportunities from qualifying direct melee hits; the current Wiki describes a 15% base chance and 2-second window, with Discipline's Merit replacing random opportunities with a rank-based qualifying-hit cadence. The manual Tennokai panel models a bounded Normal Attack / Heavy Attack or Heavy Slam cycle with event-local bonuses, combo retention, and an expected-direct-hit Truth's Flame repeated-target chain. It assumes one qualifying hit per event, one combo point per Normal Attack, and a deterministic expected-damage kill threshold; it omits stance-specific combo generation, hit/critical randomness, status-tick kills, melee-range checks, and the unquantified wind-up bonus. The standard Burst/Sustained/TTK objectives and Auto Optimize still exclude this timeline. Truth's Flame's Heat curse and Truth syndicate effect remain unmodeled. Mentor's Legacy has no rank-stat block in the upstream export; it is retained as a zero-rank manual-pick record but does not contribute a modeled damage bonus.",
    ]),
});

export const DAMAGE_QUANTIZATION_DENOMINATOR = 32;
export const CRITICAL_DAMAGE_CODE_MAX = 4095;
export const CRITICAL_DAMAGE_MULTIPLIER_MAX = 32;
export const STANDARD_ENEMY_ARMOR_CAP = 2700;
export const STANDARD_ENEMY_ARMOR_FLOOR = 200;
/** Enemy Shield Gate duration after depletion, for ordinary body hits. */
export const ENEMY_SHIELD_GATE_DURATION_SECONDS = 0.1;
/** Fraction of direct Health damage that passes an active enemy Shield Gate. */
export const ENEMY_SHIELD_GATE_BODY_DAMAGE_MULTIPLIER = 0.05;
/** Magnetic stacks deal 3% of the broken Shield/Overguard maximum each as forced Electricity DoT. */
export const MAGNETIC_BREAK_ELECTRIC_DAMAGE_PER_STACK = 0.03;
export const MAGNETIC_BREAK_ELECTRIC_DURATION_SECONDS = 6;

export const DAMAGE_TYPES = [
    "impact", "puncture", "slash",
    "heat", "cold", "electricity", "toxin",
    "blast", "radiation", "gas", "magnetic", "viral", "corrosive",
    "void", "tau", "true",
] as const;

export type DamageType = typeof DAMAGE_TYPES[number];
export type StatusDamageType = Exclude<DamageType, "true">;

/** Types whose damage can produce a status proc. True damage has no proc type. */
export const STATUS_DAMAGE_TYPES: readonly StatusDamageType[] = DAMAGE_TYPES.filter(
    (type): type is StatusDamageType => type !== "true",
);

export interface StatusEffectRule {
    /** Base time before the effect expires, in seconds. */
    durationSeconds: number;
    /** null means stacks are not capped by the status rule. */
    maxStacks: number | null;
    /** Delay before the first DoT tick; null when the status does not deal DoT. */
    firstTickSeconds: number | null;
    /** DoT tick coefficient against the proc's Modded Base Damage, where verified. */
    dotCoefficient: number | null;
    /** Delay before the Blast stack resolves. */
    detonationDelaySeconds?: number;
    /** Fraction of recorded hit damage dealt when one Blast stack expires. */
    stackExpiryDamageCoefficient?: number;
    /** Neighbor-only radial multiplier applied to summed recorded hit damage at stack cap. */
    stackCapDetonationMultiplier?: number;
    /** Minimum damage dealt when one Blast stack expires. */
    stackExpiryMinimumDamage?: number;
    /** Cold's freeze interval and residual stack count when the tenth stack lands. */
    freezeDurationSeconds?: number;
    residualStacksAfterFreeze?: number;
}

/**
 * Current enemy status durations/caps. This is a rules reference, not an encounter
 * simulator: refresh/inheritance, independent DoT instances, proc rolls, and
 * target-state transitions still require encounter logic or remain approximate.
 */
export const STATUS_EFFECT_RULES: Readonly<Record<StatusDamageType, StatusEffectRule>> = Object.freeze({
    impact: { durationSeconds: 6, maxStacks: 5, firstTickSeconds: null, dotCoefficient: null },
    puncture: { durationSeconds: 10, maxStacks: 5, firstTickSeconds: null, dotCoefficient: null },
    slash: { durationSeconds: 6, maxStacks: null, firstTickSeconds: 1, dotCoefficient: 0.35 },
    heat: { durationSeconds: 6, maxStacks: null, firstTickSeconds: 1, dotCoefficient: 0.5 },
    cold: {
        durationSeconds: 6,
        maxStacks: 10,
        firstTickSeconds: null,
        dotCoefficient: null,
        freezeDurationSeconds: 3,
        residualStacksAfterFreeze: 3,
    },
    electricity: { durationSeconds: 6, maxStacks: null, firstTickSeconds: 0, dotCoefficient: 0.5 },
    toxin: { durationSeconds: 6, maxStacks: null, firstTickSeconds: 1, dotCoefficient: 0.5 },
    blast: {
        durationSeconds: 1.5,
        maxStacks: 10,
        firstTickSeconds: null,
        dotCoefficient: null,
        detonationDelaySeconds: 1.5,
        stackExpiryDamageCoefficient: 0.3,
        stackCapDetonationMultiplier: 3,
        stackExpiryMinimumDamage: 1,
    },
    corrosive: { durationSeconds: 8, maxStacks: 10, firstTickSeconds: null, dotCoefficient: null },
    gas: { durationSeconds: 6, maxStacks: 10, firstTickSeconds: 0, dotCoefficient: 0.5 },
    magnetic: { durationSeconds: 6, maxStacks: 10, firstTickSeconds: null, dotCoefficient: null },
    radiation: { durationSeconds: 12, maxStacks: 10, firstTickSeconds: null, dotCoefficient: null },
    viral: { durationSeconds: 6, maxStacks: 10, firstTickSeconds: null, dotCoefficient: null },
    void: { durationSeconds: 3, maxStacks: null, firstTickSeconds: null, dotCoefficient: null },
    tau: { durationSeconds: 8, maxStacks: 10, firstTickSeconds: null, dotCoefficient: null },
});

export const GAS_CLOUD_BASE_RADIUS_METERS = 3;
export const GAS_CLOUD_MAX_RADIUS_METERS = 6;
export const GAS_CLOUD_RADIUS_PER_STACK_METERS = 0.3;

/** Keep the modeled 0–3m pool and 3–6m Gas annulus within the shared 20-target limit. */
export function normalizeElectricGasNeighborCounts(innerCount?: number, outerCount?: number): {
    innerCount: number;
    outerCount: number;
} {
    const normalizedInnerCount = Number.isFinite(innerCount)
        ? Math.max(0, Math.min(20, Math.floor(innerCount ?? 0)))
        : 0;
    const normalizedOuterCount = Number.isFinite(outerCount)
        ? Math.max(0, Math.min(20 - normalizedInnerCount, Math.floor(outerCount ?? 0)))
        : 0;
    return { innerCount: normalizedInnerCount, outerCount: normalizedOuterCount };
}

/**
 * Wiki-backed Gas radius estimate: start from the 3m base cloud and add 0.3m
 * for each active Gas proc, capped at 6m. Fractional stacks are retained for
 * expected-value calculations; the finite encounter passes its mean-field
 * active stack count here.
 */
export function gasCloudRadiusFromStacks(stacks: number): number {
    if (!Number.isFinite(stacks) || stacks <= 0) return 0;
    const activeStacks = Math.min(10, stacks);
    return Math.min(
        GAS_CLOUD_MAX_RADIUS_METERS,
        GAS_CLOUD_BASE_RADIUS_METERS + activeStacks * GAS_CLOUD_RADIUS_PER_STACK_METERS,
    );
}

/**
 * Expected coverage of the 3–6m Gas annulus if its configured neighbors are
 * uniformly distributed by area. The 0–3m neighbors are modeled separately.
 */
export function gasCloudOuterAnnulusCoverage(radiusMeters: number): number {
    if (!Number.isFinite(radiusMeters) || radiusMeters <= GAS_CLOUD_BASE_RADIUS_METERS) return 0;
    const radius = Math.min(GAS_CLOUD_MAX_RADIUS_METERS, radiusMeters);
    const baseArea = GAS_CLOUD_BASE_RADIUS_METERS ** 2;
    const annulusArea = GAS_CLOUD_MAX_RADIUS_METERS ** 2 - baseArea;
    return Math.max(0, Math.min(1, (radius ** 2 - baseArea) / annulusArea));
}

/** Blast's single-target stack payout at expiry/cap is an individual payout. */
export function blastStackExpiryDamage(hitDamage: number): number {
    const value = Number.isFinite(hitDamage) ? Math.max(0, hitDamage) : 0;
    if (value <= 0) return 0;
    const scaled = Math.fround(Math.fround(value) * Math.fround(STATUS_EFFECT_RULES.blast.stackExpiryDamageCoefficient ?? 0.3));
    return Math.max(STATUS_EFFECT_RULES.blast.stackExpiryMinimumDamage ?? 1, scaled);
}

/** Blast's separate cap/death radial hit deals 3× recorded damage to nearby enemies. */
export function blastStackCapDetonationDamage(totalRecordedHitDamage: number): number {
    const value = Number.isFinite(totalRecordedHitDamage) ? Math.max(0, totalRecordedHitDamage) : 0;
    return Math.fround(Math.fround(value) * Math.fround(STATUS_EFFECT_RULES.blast.stackCapDetonationMultiplier ?? 3));
}

/** Current Update 36+ faction damage type multipliers. Values are additive modifiers. */
export const FACTION_DAMAGE_TYPE_MODIFIERS: Readonly<
    Record<string, Partial<Record<DamageType, number>>>
> = Object.freeze({
    grineer: { corrosive: 0.5, impact: 0.5 },
    "kuva grineer": { impact: 0.5, corrosive: 0.5, heat: -0.5 },
    corpus: { magnetic: 0.5, puncture: 0.5 },
    "corpus amalgam": { magnetic: 0.5, electricity: 0.5, blast: -0.5 },
    infested: { heat: 0.5, slash: 0.5 },
    "infested deimos": { blast: 0.5, gas: 0.5, viral: -0.5 },
    "deimos infested": { blast: 0.5, gas: 0.5, viral: -0.5 },
    orokin: { puncture: 0.5, viral: 0.5, radiation: -0.5 },
    "the murmur": { radiation: 0.5, electricity: 0.5, viral: -0.5 },
    zariman: { void: 0.5 },
    sentient: { radiation: 0.5, cold: 0.5, corrosive: -0.5 },
    narmer: { slash: 0.5, toxin: 0.5, magnetic: -0.5 },
    techrot: { magnetic: 0.5, gas: 0.5, cold: -0.5 },
    "techrot (1999)": { magnetic: 0.5, gas: 0.5, cold: -0.5 },
    scaldra: { corrosive: 0.5, impact: 0.5, gas: -0.5 },
    "scaldra (1999)": { corrosive: 0.5, impact: 0.5, gas: -0.5 },
    anarchs: { impact: 0.5, electricity: 0.5, radiation: -0.5 },
});

const FACTION_DAMAGE_TYPE_LOOKUP_CACHE = new Map<string, Partial<Record<DamageType, number>> | null>();

export function factionDamageTypeModifier(faction: string, damageType: DamageType): number {
    let table = FACTION_DAMAGE_TYPE_LOOKUP_CACHE.get(faction);
    if (table === undefined) {
        table = FACTION_DAMAGE_TYPE_MODIFIERS[faction.trim().toLowerCase()] ?? null;
        if (FACTION_DAMAGE_TYPE_LOOKUP_CACHE.size < 64) {
            FACTION_DAMAGE_TYPE_LOOKUP_CACHE.set(faction, table);
        }
    }
    return table?.[damageType] ?? 0;
}

// Only absorb floating-point arithmetic noise at an integer boundary.
function snapTickBoundary(value: number): number {
    const nearest = Math.round(value);
    const roundoff = 4 * Number.EPSILON * Math.max(1, Math.abs(value));
    return Math.abs(value - nearest) <= roundoff ? nearest : value;
}

/** Count the one-second ticks that occur before this proc expires. */
export function countStatusDamageTicks(type: StatusDamageType, durationSeconds: number): number {
    const rule = STATUS_EFFECT_RULES[type];
    if (
        !Number.isFinite(durationSeconds) ||
        durationSeconds <= 0 ||
        rule.firstTickSeconds === null ||
        rule.dotCoefficient === null
    ) return 0;

    // Electricity and Gas tick at t=0 and expire before a tick exactly at duration.
    if (rule.firstTickSeconds === 0) {
        return Math.max(1, Math.ceil(snapTickBoundary(durationSeconds)));
    }
    // Slash, Heat, and Toxin tick at t=1 and include a tick at their expiry time.
    return Math.max(0, Math.floor(snapTickBoundary(durationSeconds - rule.firstTickSeconds)) + 1);
}

/**
 * Count periodic DoT ticks in the half-open interval [0, encounterDurationSeconds) when proc
 * opportunities occur at a regular weapon cadence starting at t=0. Independent
 * Slash/Toxin instances can use this exact schedule sum without simulating each
 * proc. It intentionally does not model weapon-specific burst spacing.
 */
export function countFiniteEncounterStatusTicks(
    type: StatusDamageType,
    statusDurationSeconds: number,
    encounterDurationSeconds: number,
    procsPerSecond: number,
): number {
    if (
        !Number.isFinite(statusDurationSeconds) || statusDurationSeconds <= 0 ||
        !Number.isFinite(encounterDurationSeconds) || encounterDurationSeconds <= 0 ||
        !Number.isFinite(procsPerSecond) || procsPerSecond <= 0
    ) return 0;

    const tickCount = countStatusDamageTicks(type, statusDurationSeconds);
    const firstTick = STATUS_EFFECT_RULES[type].firstTickSeconds;
    if (tickCount <= 0 || firstTick === null) return 0;

    let total = 0;
    for (let tickIndex = 0; tickIndex < tickCount; tickIndex++) {
        const tickAge = firstTick + tickIndex;
        const latestProcTime = encounterDurationSeconds - tickAge;
        if (latestProcTime <= 0) continue;
        // Proc opportunities occur at 0, 1/r, 2/r, ... . A tick at the
        // encounter endpoint is outside the window, including at integer cadence.
        total += Math.max(1, Math.ceil(snapTickBoundary(latestProcTime * procsPerSecond)));
    }
    return total;
}

/**
 * Damage 3.0's signed round-half-up quantization to 1/32 of Modded Base Damage.
 * Physical and elemental contributions enter this operation; uniform non-elemental
 * multipliers can be applied to its result without changing damage composition.
 */
export function quantizeDamageContribution(damage: number, moddedBaseDamage: number): number {
    if (!Number.isFinite(damage)) return 0;
    if (!Number.isFinite(moddedBaseDamage) || moddedBaseDamage <= 0) return damage;
    const magnitude = Math.floor(
        (Math.abs(damage) / moddedBaseDamage) * DAMAGE_QUANTIZATION_DENOMINATOR + 0.5,
    );
    return Math.sign(damage) * magnitude * (moddedBaseDamage / DAMAGE_QUANTIZATION_DENOMINATOR);
}

/**
 * Encode and decode the weapon's base critical damage multiplier using the current
 * 12-bit game representation. Relative critical-damage bonuses are applied after
 * this base-stat quantization. The Wiki specifies binary32 intermediate arithmetic.
 */
export function quantizeBaseCriticalDamageMultiplier(multiplier: number): number {
    if (!Number.isFinite(multiplier)) return 0;
    const f32 = Math.fround;
    const bounded = f32(Math.max(0, Math.min(CRITICAL_DAMAGE_MULTIPLIER_MAX, multiplier)));
    const scale = f32(CRITICAL_DAMAGE_CODE_MAX / CRITICAL_DAMAGE_MULTIPLIER_MAX);
    const code = Math.floor(f32(f32(bounded * scale) + f32(0.5)));
    return f32(f32(code) * f32(CRITICAL_DAMAGE_MULTIPLIER_MAX / CRITICAL_DAMAGE_CODE_MAX));
}

/** Exact probability of at least one weighted proc under independent proc/projectile rolls. */
export function probabilityAtLeastOneStatusProc(
    statusChance: number,
    multishot: number,
    typeWeight: number,
): number {
    if (![statusChance, multishot, typeWeight].every(Number.isFinite)) return 0;
    const chance = Math.max(0, statusChance);
    const projectiles = Math.max(0, multishot);
    const weight = Math.max(0, Math.min(1, typeWeight));
    if (chance <= 0 || projectiles <= 0 || weight <= 0) return 0;

    const wholeProcRolls = Math.floor(chance);
    const fractionalProcRoll = chance - wholeProcRolls;
    const noTypePerProjectile = Math.pow(1 - weight, wholeProcRolls) *
        (1 - fractionalProcRoll * weight);
    const wholeProjectiles = Math.floor(projectiles);
    const fractionalProjectile = projectiles - wholeProjectiles;
    const noTypePerAttack = Math.pow(noTypePerProjectile, wholeProjectiles) *
        (1 - fractionalProjectile * (1 - noTypePerProjectile));
    return Math.max(0, Math.min(1, 1 - noTypePerAttack));
}

/**
 * Current pre-defense DoT tick arithmetic for a single grouped stack of seeds.
 * Faction bonus on the proc seed is intentionally separate from the remaining
 * multiplier so the accumulator's +1 is not faction-scaled on the first pass.
 */
export function statusDotTickDamage(
    seedDamage: number,
    type: StatusDamageType,
    remainingMultiplier = 1,
    accumulatorProbability = 1,
): number {
    if (![seedDamage, remainingMultiplier, accumulatorProbability].every(Number.isFinite)) return 0;
    const coefficient = STATUS_EFFECT_RULES[type].dotCoefficient;
    if (coefficient === null) return 0;
    const f32 = Math.fround;
    const accumulated = f32(
        f32(seedDamage) + f32(Math.max(0, Math.min(1, accumulatorProbability))),
    );
    const weighted = f32(accumulated * f32(coefficient));
    return f32(weighted * f32(remainingMultiplier));
}

/**
 * Standard enemy incoming-damage multiplier after armor. Damage type modifiers,
 * pool-specific rules, and the game's one-damage-per-type minimum are separate.
 */
export function enemyArmorDamageMultiplier(netArmor: number): number {
    const armor = Number.isFinite(netArmor) ? Math.max(0, netArmor) : 0;
    if (armor <= 0) return 1;
    // Standard enemy armor is capped by level scaling. Keep custom values above
    // that cap on the same maximum 90% damage reduction curve.
    return 1 - 0.9 * Math.sqrt(Math.min(armor, STANDARD_ENEMY_ARMOR_CAP) / STANDARD_ENEMY_ARMOR_CAP);
}

/** Apply the standard armor rule to per-type health damage, including its 1-point floor. */
export function applyEnemyArmorToDamageByType(
    damageByType: Partial<Record<DamageType, number>>,
    netArmor: number,
): number {
    const multiplier = enemyArmorDamageMultiplier(netArmor);
    const hasArmor = Number.isFinite(netArmor) && netArmor > 0;
    return DAMAGE_TYPES.reduce((sum, type) => {
        const damage = damageByType[type] ?? 0;
        if (damage <= 0) return sum;
        if (type === "true" || !hasArmor) return sum + damage;
        return sum + Math.max(1, damage * multiplier);
    }, 0);
}

/**
 * Apply current Damage 3.0 faction modifiers after damage construction and
 * quantization, then apply enemy armor to each Health damage type. This helper
 * models Health damage only; ordered Shield/Overguard pools and Toxin bypass
 * belong to an encounter-level target model.
 */
export function applyHealthDamageTypeModifiers(
    damageByType: Partial<Record<DamageType, number>>,
    faction: string,
    netArmor = 0,
): Record<DamageType, number> {
    const armorMultiplier = enemyArmorDamageMultiplier(netArmor);
    const hasArmor = Number.isFinite(netArmor) && netArmor > 0;
    const output = Object.fromEntries(DAMAGE_TYPES.map((type) => [type, 0])) as Record<DamageType, number>;

    for (const type of DAMAGE_TYPES) {
        const damage = damageByType[type] ?? 0;
        if (damage <= 0) continue;
        const factionMultiplier = type === "true" ? 1 : 1 + factionDamageTypeModifier(faction, type);
        const factionAdjusted = damage * factionMultiplier;
        if (type === "true" || !hasArmor) {
            output[type] = factionAdjusted;
        } else {
            output[type] = Math.max(1, factionAdjusted * armorMultiplier);
        }
    }
    return output;
}

