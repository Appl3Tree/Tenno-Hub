# Optimizer comparison

Parsed 120 base and 299 current case records. Duplicate titles are numbered in execution order.

The clean base and working tree differ in independent Build Planner work. Times include assertions and concurrent machine load. Test titles identify input characteristics where available. The test source contains the full fixtures and solver assertions. Solver status is not independently instrumented. Timeouts and expectations were unchanged.

| Test | Base | Current |
| --- | --- | --- |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Wiki stance DPS objective > scores the catalog combo over its Wiki timing without target-health assumptions [occurrence 1] | Pass, 6 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Wiki stance DPS objective > returns the same Wiki-combo score from the optimizer result [occurrence 1] | Pass, 2 ms | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Wiki stance DPS objective > changes mod selection when Wiki forced-Slash weight makes duration valuable [occurrence 1] | Pass, 3 ms | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > slot-specific Forma accounting > counts a moved polarity as changes to both physical slots [occurrence 1] | Pass, 0 ms | Pass, 0 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > includes Maiming Strike in the selected slide attack's legal critical builds [occurrence 1] | Pass, 150 ms | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > applies selected Arcane proc effects through the configured conditional state [occurrence 1] | Pass, 1 ms | Pass, 13 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > applies active Overguard status rules to target assumptions [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > applies an explicit boss Blast stack cap without changing other status caps [occurrence 1] | Pass, 0 ms | Pass, 0 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Wiki-complete Sentient Surge available to Ocucor Auto Optimize [occurrence 1] | Pass, 5 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > selects Range Advantage only when the modeled target is beyond the Wiki's 10m threshold [occurrence 1] | Pass, 1 ms | Pass, 7 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > selects Seismic Wave for slam builds but not for a normal melee attack [occurrence 1] | Pass, 2 ms | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > does not score direct-hit per-status damage bonuses on source-marked AoE attacks [occurrence 1] | Pass, 1 ms | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Nukor Microwave independently of weapon conditional state [occurrence 1] | Pass, 1 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > does not score direct-hit per-status damage bonuses on source-marked AoE attacks [occurrence 2] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > excludes mods with no parsed effect from automatic candidates [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > preserves future-relevant elemental order in Forma beam search [occurrence 1] | Pass, 6 ms | Pass, 31 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > applies Wiki Auto-Spool cadence only to source-verified attack modes [occurrence 1] | Pass, 2 ms | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps standard sniper mods visible beside flawed variants for Perigale Prime [occurrence 1] | Pass, 1 ms | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > maps legacy stat-focused goals onto the two damage objectives [occurrence 1] | Pass, 0 ms | Pass, 0 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > slot-specific Forma accounting > does not move a weapon polarity to a different slot for free [occurrence 1] | Pass, 1 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > requires explicit Warframe armor before considering Primary Bulwark [occurrence 1] | Pass, 14 ms | Pass, 24 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > selects Expected TTK arcanes by finite kill time instead of proxy DPS [occurrence 1] | Fail, 21 ms | Pass, 9 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > stops Expected TTK refinement when the build already kills on its first attack [occurrence 1] | Fail, 4 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > parses sourced weak-point conditions and Hunter Munitions Slash procs [occurrence 1] | Pass, 3 ms | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Wiki-complete Proton Jet and Proton Snap available when their latch state is selected [occurrence 1] | Pass, 2 ms | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > parses Critical Focus's aimed critical chance and critical damage [occurrence 1] | Pass, 2 ms | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Galvanized Reflex Initial Combo stacks for heavy attacks [occurrence 1] | Pass, 1 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > includes the selected heavy attack's active combo tier in exact objective scoring [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > marks fully unparsed damage mods and excludes them from automatic candidates [occurrence 1] | Pass, 1 ms | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches brute-force scoring for a small capacity-constrained candidate set [occurrence 1] | Pass, 6 ms | Pass, 18 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > reassigns non-element mods across polarities before pruning Forma builds [occurrence 1] | Pass, 1 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > covers instantaneous, simultaneous, and attack-specific burst modes [occurrence 1] | Pass, 1 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > withholds finite Auto-Spool timing when source-backed cadence or variable shots are incomplete [occurrence 1] | Pass, 3 ms | Pass, 9 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > models Wiki-backed Auto-Spool pellet, status, rate, and fresh-magazine ramps [occurrence 1] | Fail, 7 ms | Pass, 131 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > has burst count and delay metadata for every catalog attack marked Burst [occurrence 1] | Pass, 1 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores same-trigger Galvanized direct damage in the Expected TTK objective [occurrence 1] | Fail, 5 ms | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores alternate Incarnon paths with the finite Expected TTK objective [occurrence 1] | Fail, 13 ms | Pass, 127971 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Toxin as Shield-bypassing damage while retaining the Overguard pool [occurrence 1] | Pass, 1 ms | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches nine-candidate five-slot exhaustive legal-build oracles across representative attack modes [occurrence 1] | Pass, 7134 ms | Pass, 5329 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > excludes Semi-Rifle Cannonade from the Torid because its Incarnon form is held [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > prefers front-loaded direct damage for burst over ramping status packages [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores expected Blast cap and on-death radial damage against configured nearby targets [occurrence 1] | Pass, 1 ms | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Electric and Gas status ticks against explicitly configured nearby targets [occurrence 1] | Pass, 1 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > applies direct damage per status bonuses to displayed direct-hit damage [occurrence 1] | Pass, 0 ms | Pass, 0 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > treats magnetic as favored against corpus and radiation as resisted [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > measures each mod against the complete build with that mod removed [occurrence 1] | Pass, 1 ms | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > summarizes conditional effects that contribute to the modeled build [occurrence 1] | Pass, 1 ms | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > does not award radiation confusion utility against ungrouped corpus targets [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > allows magnetic-gated conditionals only when the target can actually be affected [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > allows magnetic status value on overguarded shieldless targets [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > prefers the bane/crit acceltra prime scaling build over the magnetic variant against grineer [occurrence 1] | Pass, 1 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches a bounded exhaustive Expected TTK optimum across joint mod and Arcane choices [occurrence 1] | Fail, 4 ms | Pass, 146690 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps custom Riven element order in the optimizer's elemental diversity key [occurrence 1] | Pass, 0 ms | Pass, 0 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > requires explicit maximum and current Energy before considering Primary Overcharge [occurrence 1] | Pass, 2 ms | Pass, 21 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > checks every Arcane rank against Expected TTK when inventory is unrestricted [occurrence 1] | Fail, 7 ms | Pass, 12 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > leaves an arcane slot empty when every candidate has zero objective value [occurrence 1] | Pass, 5 ms | Pass, 7 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > selects Spring-Loaded Broadhead when its Wiki distance condition is met [occurrence 1] | Pass, 1 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses Synth Charge's final-magazine-hit damage while optimizing eligible pistols [occurrence 1] | Pass, 3 ms | Pass, 7 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > parses Condition Overload as an additive per-status melee damage effect [occurrence 1] | Pass, 1 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > only gives Enduring Affliction optimizer value when Lifted is explicitly active [occurrence 1] | Pass, 1 ms | Pass, 7 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Berserker Fury's conditional melee attack speed in the modeled effect [occurrence 1] | Pass, 1 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > normalizes a burst weapon's base shot rate from catalog burst metadata [occurrence 1] | Pass, 0 ms | Pass, 0 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses Auto-Spool timing when the optimizer scores a target-specific encounter [occurrence 1] | Fail, 4 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores a Vasto Incarnon build within its Wiki-listed 24-round form [occurrence 1] | Fail, 4 ms | Pass, 49 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > ranks Expected TTK builds with the same finite encounter that reports their result [occurrence 1] | Fail, 14 ms | Pass, 2346 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses deterministic target kill cadence for realistic Galvanized per-status scoring [occurrence 1] | Pass, 1 ms | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches the exhaustive finite-encounter optimum for a five-mod legal subset [occurrence 1] | Fail, 4 ms | Fail, 45535 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches an exhaustive legal-build optimum on a small candidate pool [occurrence 1] | Pass, 11 ms | Pass, 40 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > treats all same-element bonuses as living in the first slot that introduced that element [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > includes Blast procs applied during the final fuse window in pack scoring [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > counts stacked conditional damage-per-status bonuses for scaling [occurrence 1] | Pass, 0 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > reports the exact normalized pool and immunity assumptions used for scoring [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > explains Galvanized Steel's heavy-only critical chance contribution [occurrence 1] | Pass, 1 ms | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > treats magnetic as resisted and toxin as favored against narmer [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores optimized arcanes against final refined builds across weapon classes [occurrence 1] | Pass, 10847 ms | Pass, 154896 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps the best Laetum evolution path in the refinement shortlist after path-specific optimization [occurrence 1] | Fail, 10 ms | Pass, 1081471 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > does not lose the selected objective when candidates or Forma options expand [occurrence 1] | Pass, 18 ms | Pass, 46 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses named single-attack exalted stats instead of the stale top-level weapon record [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > enforces incompatibility between standard and flawed variants with different catalog parents [occurrence 1] | Pass, 1 ms | Pass, 7 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > includes delayed single-target Blast proc damage in burst and sustained objectives [occurrence 1] | Pass, 0 ms | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps single-target Blast score independent of a target-specific cap [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses the documented kill uptime and partial-stack estimate for conditional direct damage [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > explains main-mod gains on top of fixed effects and the selected arcane [occurrence 1] | Pass, 1 ms | Pass, 11 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > does not count magnetic as an affecting status on shieldless grineer targets [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > can zero out specific status types via target profile override [occurrence 1] | Pass, 0 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches a bounded exhaustive joint mod-and-arcane optimum [occurrence 1] | Pass, 1818 ms | Pass, 18008 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores the cold Phantasma Beam magazine lower while preserving warmed sustained output [occurrence 1] | Pass, 1 ms | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > prefers standard mod variants over flawed ones when both are available [occurrence 1] | Pass, 1 ms | Pass, 215 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > anchors duplicate primary elements to their first slot when resolving proc weights [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Blast cap radial out of single-target scoring unless neighbors are configured [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores outer Gas neighbors using steady-state cloud radius and area coverage [occurrence 1] | Pass, 0 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses one conditional-state estimate for both burst and sustained objectives [occurrence 1] | Pass, 0 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > names status damage, duration, and punch-through effects in build explanations [occurrence 1] | Pass, 1 ms | Pass, 9 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses entered target pools and immunities when scoring a custom profile [occurrence 1] | Pass, 0 ms | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > does not spend a status-gated preview calculation for initial-state scoring [occurrence 1] | Pass, 0 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > invalidates a cached custom-target score context when the target is edited [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps a legal War build and avoids frozen-only arcanes when no Exilus improves its objective [occurrence 1] | Pass, 2465 ms | Pass, 29831 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > respects the configured max forma cap during optimization [occurrence 1] | Pass, 3479 ms | Pass, 23293 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > preserves capacity-feasible slot placement for Cedo's alternate-fire build [occurrence 1] | Pass, 2694 ms | Pass, 26003 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps respected-capacity acceltra builds within capacity and avoids toxin-only arcanes on viral setups [occurrence 1] | Pass, 2428 ms | Fail, 31462 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > finds a viral-oriented scaling build for Nataruk against Grineer [occurrence 1] | Pass, 2949 ms | Pass, 50774 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > damage calculation ramp interactions > uses the wiki average crit formula instead of exponential crit tiers [occurrence 1] | Pass, 0 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > damage calculation ramp interactions > keeps arsenal damage free of faction multipliers [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > damage calculation ramp interactions > lets per-hit crit scaling benefit from added multishot [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > damage calculation ramp interactions > lets next-magazine status scaling build stacks faster with multishot [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > damage calculation ramp interactions > keeps flawed training variants in the rifle mod pool as distinct candidates [occurrence 1] | Pass, 1 ms | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > damage calculation ramp interactions > does not stack pressure point family variants in the same optimized melee build [occurrence 1] | Pass, 28 ms | Pass, 226 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > damage calculation ramp interactions > hides internal-only melee mod variants from melee candidate pools [occurrence 1] | Pass, 0 ms | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > damage calculation ramp interactions > treats Laetum Auto Radial Attack as Incarnon scope [occurrence 1] | Pass, 0 ms | Pass, 0 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > damage calculation ramp interactions > ignores reload downtime for Incarnon-form selected attacks [occurrence 1] | Pass, 1 ms | Pass, 2 ms |

## Current-only cases

| Test | Current |
| --- | --- |
| src/domain/logic/__tests__/buildOptimizer.test.ts > mixed-defense elemental pair refinement > closes the mixed-defense search after alternate seeds change the winning build [occurrence 1] | Pass, 42519 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > mixed-defense elemental pair refinement > recovers a coordinated primary and combined element replacement [occurrence 1] | Pass, 135006 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > shared finite area critical bonuses > keeps cold critical bonuses on direct hits only [occurrence 1] | Pass, 9 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > shared finite area critical bonuses > keeps puncture critical bonuses on direct hits only [occurrence 1] | Pass, 8 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > shared finite beam critical rolls > uses a single critical roll for combined held-beam multishot [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > shared optimizer score proxy > applies the magazine-average damage bonus once to direct and status damage [occurrence 1] | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > shared optimizer score proxy > preserves per-shot interaction between magazine bonuses and weapon damage ramp [occurrence 1] | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Beast Claw Conditioning optimizer legality > never selects more than one of the mutually exclusive Conditioning mods [occurrence 1] | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Shell Rush charged-attack optimization > selects the sourced Charge Rate mod for a Corvas charged-shot build [occurrence 1] | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > source-backed charged-mode optimizer coverage > scores the verified charged attack rows in finite Expected TTK [occurrence 1] | Pass, 10 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > source-backed Penta grenade optimizer coverage > optimizes the bounded single-grenade impact-plus-detonation sequence for Burst and Expected TTK [occurrence 1] | Pass, 19 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > source-backed Penta grenade optimizer coverage > uses Napalm Grenades' bounded damage conversion manually but excludes its unmodeled side events from Auto Optimize [occurrence 1] | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > source-backed Aegrit single-bomb optimizer coverage > optimizes one immediate Direct Hit-plus-Detonation event and guards the component row [occurrence 1] | Pass, 83 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > source-backed Kulstar rocket optimizer coverage > optimizes one direct-hit rocket blast and rejects scattered cluster components [occurrence 1] | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > source-backed Vulcax charged-impact optimizer coverage > optimizes the bounded Impact-plus-Radial sequence and rejects its standalone component [occurrence 1] | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > source-backed single-charge throwables optimizer coverage > optimizes each detonation row independently without adding mines or blocking Purity scope [occurrence 1] | Pass, 15 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Beast Claw elemental conversion optimizer legality > never selects more than one of the mutually exclusive elemental conversion mods [occurrence 1] | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > scores a supported target-aware cycle and Auto Optimize can choose a Tennokai damage mod [occurrence 1] | Pass, 20 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > scores Opportunity's Reach window while disclosing the contact assumption for its range [occurrence 1] | Pass, 25 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > scores Tennokai Status Chance through modeled Slash Bleed applications [occurrence 1] | Pass, 11 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > optimizes Truth's Flame's repeated-target Tennokai chain and discloses omitted player-side effects [occurrence 1] | Pass, 14 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > models Relentless Combination Slash events in Tennokai Cycle DPS [occurrence 1] | Pass, 1833 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > models True Punishment's expected combo gain only in the Tennokai cycle [occurrence 1] | Pass, 806 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > optimizes Enduring Strike only when the Tennokai target is explicitly Lifted [occurrence 1] | Pass, 797 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > optimizes Guardian Derision only with a positive successful-block assumption in Tennokai Cycle DPS [occurrence 1] | Pass, 627 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > matches seeded two-slot R0–R2 Tennokai winners with successful block events [occurrence 1] | Pass, 3688 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > matches seeded three-slot R0–R2 exact Tennokai winners with Enduring Strike on Lifted targets [occurrence 1] | Pass, 12998 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > matches seeded two-slot R0–R1 exact winners with both combo chance mods [occurrence 1] | Pass, 1864 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > matches seeded three-slot R1–R3 exact winners across melee weapon and faction strata [occurrence 1] | Pass, 11916 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > matches seeded R0–R2 exact winners when Relentless Combination is available [occurrence 1] | Pass, 5274 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > matches seeded three-slot R0–R3 exact winners with Relentless Combination [occurrence 1] | Pass, 38747 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > matches seeded four-slot R0–R2 exact Tennokai winners with Relentless Combination [occurrence 1] | Pass, 24331 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > matches seeded five-slot R0–R2 exact Tennokai winners across four melee targets [occurrence 1] | Pass, 43156 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Tennokai Cycle DPS objective > keeps a Tennokai enabler in a legal full-pool eight-slot result [occurrence 1] | Pass, 1277 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > attack falloff optimizer propagation > selects a range mod only when the configured distance makes its falloff extension valuable [occurrence 1] | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > can compare strict-window damage with the unchanged full-tail score [occurrence 1] | Pass, 137 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > scores alternate configurations using only damage inside the window [occurrence 1] | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > selects the audited locally stable Braton Prime multishot build for the fixed window [occurrence 1] | Pass, 74857 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > finds the fixed-window damage ceiling for Acceltra Prime on mixed Corpus pools [occurrence 1] | Pass, 340055 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > runs the exact fixed-window closeout after mixed-pool proxy convergence [occurrence 1] | Pass, 113212 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > retains the mixed-family pair improvement for shielded fixed windows [occurrence 1] | Pass, 54313 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > retains a sampled faction and Status Chance pair for mixed-pool windows [occurrence 1] | Pass, 90330 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns an exact strict-window score at the configured attack distance [occurrence 1] | Pass, 67552 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns an exact strict-window score for a shield-heavy hybrid shotgun [occurrence 1] | Pass, 43455 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > allocates ranks within capacity in the five-slot R1 window oracle [occurrence 1] | Pass, 4614 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > uses a maintained Custom stack snapshot when optimizing fixed-window builds [occurrence 1] | Pass, 51283 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns a strict-window score for an Infested target pool [occurrence 1] | Pass, 35713 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > keeps the extra Overguard pair-candidate family available to first-round refinement [occurrence 1] | Pass, 54118 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > beats the sampled status-damage and critical pair on shield-only pools [occurrence 1] | Pass, 86059 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > scores a strict window for a high-health armored target [occurrence 1] | Pass, 47514 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > includes an uncharged startup windup in finite optimizer scores and explains it [occurrence 1] | Pass, 9 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > prefers the faster kill when fixed-window damage is capped [occurrence 1] | Pass, 9 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps slot alternatives across outgoing effect families in melee Expected TTK refinement [occurrence 1] | Pass, 317588 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Wiki-backed headshot bonuses at the configured hit share and keeps weak-point-only bonuses unscored [occurrence 1] | Pass, 11 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores one bounded on-death Blast only for a direct Jat Kittag Normal Attack Burst kill [occurrence 1] | Pass, 17 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Entropy Detonation out of Auto Optimize while disclosing its unmodeled area effect [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > explains Spring-Loaded Blade's rank-specific temporary Range and keeps it out of Auto Optimize [occurrence 1] | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Amalgam Furax Body Count out of Auto Optimize instead of scoring only its supported stats [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > retains Vile Discharge when optimizing the full Embolist catalog for its cycle objective [occurrence 1] | Pass, 3611 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > optimizes Precision Strike only for Tonkor direct-hit reload scoring [occurrence 1] | Pass, 359 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Primary Deadhead's Wiki headshot bonus when the configured target can be headshot [occurrence 1] | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > models Bell Ringer Impact procs but excludes its unmodeled knockdown from Auto Optimize [occurrence 1] | Pass, 0 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > selects Magnetic Strike for a shielded Corpus target [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores the bounded Volatile Variant direct-hit sequence for both Sporothrix profiles [occurrence 1] | Pass, 216 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses Cyngas Auto-Burst timing inside finite Expected TTK for both profiles [occurrence 1] | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Higasa's gauge-gated Charged Shot out of damage optimization [occurrence 1] | Pass, 0 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Larkspur charged single-target damage while disclosing unscored Knockdown control [occurrence 1] | Fail, 6979 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses configured first-source Heat bonuses in Expected TTK optimization [occurrence 1] | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses repeated-target cadence for ordinary kill bonuses without granting opening-window stacks [occurrence 1] | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps a fast finite-TTK elemental and fire-rate build [occurrence 1] | Pass, 73325 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > retains cross-class Expected TTK scores when Galvanized cadence affects shortlist ranking [occurrence 1] | Pass, 103835 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps chained elemental and critical-status transitions in mixed-defense TTK [occurrence 1] | Fail, 142107 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > retains reload-triggered fire-rate replacements for finite TTK status-tail comparisons [occurrence 1] | Pass, 88342 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps the exact best Laetum full-pool finite-TTK score [occurrence 1] | Pass, 126251 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns a legal strict-window build for shielded Kuva Nukor [occurrence 1] | Pass, 112209 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns an exact strict-window score for an explosive weapon [occurrence 1] | Pass, 380541 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns an exact strict-window score for a shield-heavy Incarnon secondary [occurrence 1] | Pass, 74097 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > keeps full-tail diagnostics separate from the strict five-second score [occurrence 1] | Pass, 219 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns a strict-window score for a baseline Laetum build [occurrence 1] | Pass, 66014 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns a strict-window score for a magnetic shield target pool [occurrence 1] | Pass, 100366 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > retains sampled same-family and lock-interaction pair improvements for mixed defenses [occurrence 1] | Fail, 254941 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > retains sampled elemental/status and tempo/critical pairs for mixed defenses [occurrence 1] | Pass, 161384 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > scores Mausolon's linked Auto radial hit on the directly struck target [occurrence 1] | Pass, 163 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > starts reload-triggered buffs inactive in the finite DPS window [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > uses kill time to break capped fixed-window mod ties [occurrence 1] | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > carries faction and player headshot assumptions into optimizer damage profiles [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Combustion Beam for a configured Beam kill-group Burst and excludes unsupported contexts [occurrence 1] | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > shows the Thermagnetic Shells bounded Burst optimizer scope [occurrence 1] | Pass, 12 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Finishing Touch out of Auto Optimize while explaining the unsupported finisher event [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Bursting Mass out of Auto Optimize while disclosing its stored-projectile sequence [occurrence 1] | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Combat Reload out of Auto Optimize despite a manual active-buff snapshot [occurrence 1] | Pass, 103 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches seeded Vile Discharge optimizer winners across four target strata [occurrence 1] | Pass, 570 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > only optimizes Sentient Incision when its adaptive element is resolved for the selected score [occurrence 1] | Pass, 51 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > discloses and excludes Melee Influence until nearby status spread is modeled [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > discloses rank-specific Motus Impact aerial reach and keeps it out of damage optimization [occurrence 1] | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > explains Bloodthirst as companion healing and excludes it from damage optimization [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > does not score Cold critical damage on source-marked AoE attacks [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps incomplete Ambassador and Tenet Plinx charged sequences out of optimization [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses kill time alone to rank finite Expected TTK results [occurrence 1] | Pass, 0 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps saturated Galvanized stacks exact in the realistic Expected TTK feedback loop [occurrence 1] | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps the improved full-pool finite-TTK score with on-reload fire-rate candidates [occurrence 1] | Pass, 252456 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > optimizes Laetum mixed-defense Expected TTK with discrete pool scoring [occurrence 1] | Pass, 280014 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > closes mixed-defense Expected TTK on an exact one-mod neighborhood [occurrence 1] | Pass, 499998 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps the best finite-TTK fire-rate alternative with rank-limited inventory [occurrence 1] | Pass, 101548 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > optimizes Torid against the fixed Grineer target with its attached cloud stream [occurrence 1] | Pass, 75139 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Quanta direct-hit cubes with the linked contact explosion [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > limits Owned Only rank search to copies recorded at exact ranks [occurrence 1] | Pass, 5 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns a legal strict-window build for shielded Nataruk Perfect Shot [occurrence 1] | Pass, 58034 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns an exact strict-window score for a shield-heavy rifle build [occurrence 1] | Pass, 188929 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns an exact strict-window score for a shield-heavy companion weapon [occurrence 1] | Pass, 141452 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > honors a maintained Custom stack snapshot in fixed-window scoring [occurrence 1] | Pass, 123 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns a strict-window score for a shielded heavy-slam build [occurrence 1] | Pass, 80790 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > returns strict-window scores for Overguard target pools [occurrence 1] | Pass, 333083 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > scores status damage in strict mixed-defense windows with the discrete pool model [occurrence 1] | Pass, 74205 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > retains sampled critical pairs against pure Overguard pools [occurrence 1] | Pass, 173144 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > divides applied single-target damage by five seconds and clips overkill [occurrence 1] | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > selects Arcanes by the exact fixed-window score [occurrence 1] | Pass, 12 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > fixed-window DPS objective > excludes configured neighboring targets from its score [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Eximus Advantage only for a headshot-enabled Eximus target [occurrence 1] | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Pain Points only on modeled weak-point Primary Fire hits [occurrence 1] | Pass, 24 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > models Stinging Truth's flat magazine bonus but keeps Truth's unmodeled radial effect out of Auto Optimize [occurrence 1] | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches the seeded Thermagnetic Shells owned-rank optimizer oracle 20261175 [occurrence 1] | Pass, 183 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Hunter's Bonesaw out of Auto Optimize while explaining its Ground Finisher boundary [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps holstered magazine reload mods out of Auto Optimize until weapon-switch timing is modeled [occurrence 1] | Pass, 8 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Vile Discharge only through its dedicated Embolist cycle objective [occurrence 1] | Pass, 187 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Overpressured Rounds excluded from Auto Optimize while documenting the manual Burst snapshot [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Wiki-modeled Nightwatch Napalm eligible and scores it in finite Expected TTK [occurrence 1] | Pass, 21110 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > excludes accuracy-changing mods while their spread trade-off is unmodeled [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > optimizes Motus Setup only when its static jump-landing buff is active [occurrence 1] | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > discloses Harkonar Scope's rank-specific sniper combo duration and excludes it from scoring [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Corrupt Charge's initial combo in Burst and keeps its timer effect out of untimed scoring [occurrence 1] | Pass, 122 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Owned Only optimization stable when the same polarities move between unlocked slots [occurrence 1] | Pass, 105 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses Wiki Auto-Burst, Auto-Charge, and Semi-Auto triggers for Battacor and Morgha [occurrence 1] | Pass, 8 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > discloses and excludes Coda Bassocyst Alt-Fire's delayed multi-target mite model [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Simulor orb-history attacks reference-only [occurrence 1] | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > retains a fast legal finite-TTK build with tempo candidates [occurrence 1] | Pass, 102857 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps a better elemental/base-damage replacement slot in full-pool finite-TTK refinement [occurrence 1] | Pass, 26088 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > scores Soma Prime finite TTK with discrete mixed-defense pool transitions [occurrence 1] | Pass, 1648757 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > retains a competitive multi-element build in mixed-defense Expected TTK [occurrence 1] | Pass, 204035 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses a sourced Held beam ramp for Burst and sustained Scaling [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > does not invent a usable mod rank for owned copies with unknown rank [occurrence 1] | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > reuses a status-gated preview when the prerequisite status is immune [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches seeded exhaustive joint mod-and-Arcane optima across weapon classes [occurrence 1] | Pass, 2427846 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > drops a rank-zero Cedo mod when its removal improves finite Expected TTK [occurrence 1] | Pass, 90216 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > uses the final Expected TTK pass for a Mausolon Archwing critical replacement [occurrence 1] | Pass, 29282 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > shows calculated critical stats and direct damage per status in build highlights [occurrence 1] | Pass, 7 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches seeded exhaustive three-slot mod-and-Arcane optima across weapon classes [occurrence 1] | Pass, 1797528 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches a seeded four-mod, three-slot ranked Expected TTK oracle with an empty Arcane slot [occurrence 1] | Pass, 36494 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > includes Torid's attached cloud in fast scoring and finite Expected TTK [occurrence 1] | Pass, 171 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > selects Vigilante Supplies for its modeled set bonus and skips other unscored Exilus utility [occurrence 1] | Pass, 48070 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Exilus-assisted Expected TTK builds within capacity and the total Forma cap [occurrence 1] | Fail, 78156 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Vigilante set optimizer scoring > scores selected and external pieces in fast and finite damage objectives [occurrence 1] | Pass, 1808 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Nira set optimizer scoring > scores external pieces for slam Burst and finite TTK, and selects the set mod [occurrence 1] | Pass, 296 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Gladiator set optimizer scoring > scores combo-scaled melee Critical Chance in fast and finite damage objectives [occurrence 1] | Pass, 219 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Gladiator optimizer selection > selects a combo-duration Gladiator mod when its set bonus improves the melee objective [occurrence 1] | Pass, 6 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Sacrificial set optimizer scoring > scores and selects the two-piece melee set on a Sentient target [occurrence 1] | Pass, 174 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Strain Infection optimizer scope > uses cysts for Burst while excluding them from Scaling, finite TTK, and 5s Avg DPS [occurrence 1] | Pass, 1760 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Strain Fever optimizer scope > allows Helminth Claws Burst with a positive cyst snapshot and blocks unsupported objectives [occurrence 1] | Pass, 305 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Swipe group scoring > scores rank-capped extra Kavat targets with the disclosed claw follow-through proxy only for Burst and Scaling [occurrence 1] | Pass, 213 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > seeded Swipe group optimizer oracle > matches exact two-slot rank-limited winners across Kavat claws and entered group sizes [occurrence 1] | Pass, 472 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > seeded Combustion Beam group optimizer oracle > matches exact two-slot R0–R2 owned-rank winners across Beam weapons and factions [occurrence 1] | Pass, 223 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Static Discharge optimizer scope > keeps the mod out of standard Auto Optimize while the manual cycle report is available [occurrence 1] | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Energy Channel optimizer scope > keeps the mod out of Burst and sustained Auto Optimize while exposing its manual raw snapshot [occurrence 1] | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Avenging Truth optimizer scope > keeps the raw Heavy Attack snapshot outside target scoring and Auto Optimize [occurrence 1] | Pass, 7 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > seeded Vulcan Blitz optimizer oracle > matches exhaustive two-slot owned-rank winners across target factions, defenses, and neighbor distances [occurrence 1] | Pass, 295 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Acid Shells bounded Burst group scoring > scores an entered same-profile group and keeps the mod out of unsupported objectives [occurrence 1] | Pass, 15 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Acid Shells bounded Burst group scoring > matches four seeded randomized two-slot R0–R2 owned-rank winners [occurrence 1] | Pass, 199 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Battacor Sentient Barrage optimizer scope > uses the augment only for a ready, charged direct Burst snapshot [occurrence 1] | Pass, 16 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Battacor Sentient Barrage optimizer scope > matches four seeded randomized two-slot rank-limited pools across target factions and charge snapshots [occurrence 1] | Pass, 1004 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Dreadful Killshot optimizer scope > uses the current-health snapshot only for Burst and excludes it from other optimizer goals [occurrence 1] | Pass, 247 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Necrophagic Vigor optimizer scope > allows direct Hema Burst optimization only with a positive prior-reload drain snapshot [occurrence 1] | Pass, 116 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > seeded Necrophagic Vigor Burst optimizer oracle > matches exhaustive two-slot owned-rank winners across Hema targets and drain snapshots [occurrence 1] | Pass, 536 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Deadly Maneuvers optimizer scope > allows Burst optimization only with a positive Magnus headshot snapshot [occurrence 1] | Pass, 242 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Critical Precision and Unseen Dread optimizer scope > offers Critical Precision to Burst optimization only on Tiberon Burst rows with a positive snapshot [occurrence 1] | Pass, 302 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Critical Precision and Unseen Dread optimizer scope > offers Unseen Dread to direct Burst optimization only while the invisibility snapshot is active [occurrence 1] | Pass, 132 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Critical Precision and Unseen Dread optimizer scope > offers Critical Mutation only for a positive prior-kill snapshot on the Catabolyst Primary Burst row [occurrence 1] | Pass, 87 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Critical Precision and Unseen Dread optimizer scope > scores Ripkas Critical Chance while disclosing its linked Shotgun reload bonus [occurrence 1] | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Critical Precision and Unseen Dread optimizer scope > keeps Javlok Magazine Capacity eligible while disclosing its linked Sword and Shield combo boundary [occurrence 1] | Pass, 154 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Critical Precision and Unseen Dread optimizer scope > keeps Bhisaj-Bal Status Chance optimizer-eligible while disclosing its unsimulated healing trigger [occurrence 1] | Pass, 4 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > seeded Burst and Scaling optimizer oracles > matches exhaustive one-slot owned-rank Burst winners for both Simulor profiles [occurrence 1] | Pass, 217 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > seeded Burst and Scaling optimizer oracles > matches exhaustive owned Volatile Variant ranks across randomized target snapshots [occurrence 1] | Pass, 13356 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > Static Discharge optimizer scope > keeps the mod out of standard Auto Optimize while the manual cycle report is available [occurrence 2] | Pass, 3 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > seeded Burst and Scaling optimizer oracles > matches four randomized, rank-limited three-slot pools for both objectives [occurrence 1] | Pass, 3611 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches a seeded six-mod, four-slot max-rank 5s Avg DPS oracle across weapon classes [occurrence 1] | Pass, 84642 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches a seeded six-mod, four-slot max-rank Expected TTK oracle across weapon classes [occurrence 1] | Pass, 395324 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches seeded eight-mod, five-slot max-rank Expected TTK and 5s DPS oracles across weapon classes [occurrence 1] | Pass, 820160 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches a seeded five-mod, three-slot rank-limited Expected TTK oracle across weapon classes [occurrence 1] | Pass, 305300 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches seeded five-mod, five-slot R1-R2-owned Expected TTK oracles across weapon classes [occurrence 1] | Pass, 260846 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches seeded Cedo and Broken War five-mod, five-slot mixed R1-R3-owned Expected TTK oracles [occurrence 1] | Pass, 514719 ms |

## Base-only cases

| Test | Base |
| --- | --- |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > discloses and excludes unscored hit-location damage from Auto Optimize [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Combustion Beam out of Auto Optimize until its kill explosion is modeled [occurrence 1] | Pass, 2 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Vulcan Blitz out of Auto Optimize until its kill explosion is modeled [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > does not optimize an owned Arcane rank whose hit-location bonus is unscored [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Motus Setup manually selectable but excludes its unmodeled jump timing from Auto Optimize [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > excludes partially parsed mods when a remaining damage-related line is unsupported [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > keeps Volatile Variant out of automatic builds until its direct-hit explosion behavior is modeled [occurrence 1] | Pass, 1 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > reserves finite-TTK refinement for tempo candidates that the proxy undervalues [occurrence 1] | Fail, 1400 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > matches exhaustive joint Expected TTK mod-and-Arcane optima across eight weapon attack profiles including partial Galvanized stacks [occurrence 1] | Fail, 7 ms |
| src/domain/logic/__tests__/buildOptimizer.test.ts > build optimizer scoring > does not fill Exilus with movement-only or other unscored utility mods [occurrence 1] | Pass, 3747 ms |

A matching title does not establish identical fixtures or solver behavior. The clean base has missing damage exports, which also prevent its production build.
