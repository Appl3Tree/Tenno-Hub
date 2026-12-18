# Build Planner performance overhaul

## Scope and release decision

This is an independent Build Planner engineering workstream. Preserve correlated status histories, critical-hit relationships, probability weights, legal builds, search quality and the existing objectives. No broad rewrite is part of the account integration. Build Planner performance remains **HOLD** against its existing test limits. The account release decision is evaluated separately against current main.

## Comparison points

| Point | Commit | Scope |
| --- | --- | --- |
| Historical merge base | `c7d80574715104bc2e62924e1caff46857488493` | Earlier baseline predates correlated status histories and several finite-scoring APIs. |
| Current origin/main | `c76cedf4dfbcbff49242c74205b7eb015e7dcf62` | Fetched for this review. Contains `6e2f96342449fa38638dac42579707fbf136925e`. |
| Account candidate | Main above plus uncommitted account overlay | Isolated checkout `account-release-candidate worktree`. No optimizer, damage engine, worker or capacity files changed from main. See [candidate manifest](docs/account-release-candidate-manifest.md). |

The original workspace remains on `codex/account-api-integration` at `c4a9e5d107b4063b48a385cd3883fa802b2ae5c5` with unrelated changes preserved. The previous 4.792-second historical comparison and 47.296-second isolated five-mod result compared a much older base with an accumulated workspace. They cannot attribute correlated-history cost to account integration. The historical bisection first observed the slowdown at `6e2f9634`, following `d2f16f03`, and ancestry checks place that commit on current main.

## Measurements

The five-mod synthetic rifle test was run sequentially with one default Vitest worker and its original five-second limit. Main failed at 40.117 seconds and the candidate failed at 40.685 seconds. Both are timeouts. One sample per tree does not establish a statistically significant difference. The same test previously passed in 1.376 seconds on the old merge base. The [historical 14-case report](docs/account-optimizer-final-results.md) contains all original test names, inputs, expected outcomes, base/current times and limits.

The bounded current-main comparisons use the same test source, dependency installation, single thread pool worker and original test limits. An external cutoff is recorded as inconclusive. See [current comparisons](docs/account-main-optimizer-comparison.md). Test-oracle time includes exhaustive enumeration and is not production Auto Optimize latency.

## Correctness and profiling

The prior CPU profile contained 33,351 samples. `mergeEncounterPoolStates` accounted for 11,902, `encounterPoolStateKey` for 3,159, `applyEncounterStatusTick` for 3,094, and garbage collection for 3,175. These are sampled counts, not additive elapsed-time measurements. State histories are retained to preserve correlated status, critical and pool transitions. No peak heap measurement was retained for that profile. The historical exact common-event correction preserves weighted times when kill events differ. The [diagnostics](docs/account-optimizer-diagnostics.md) also record fixed-legal-build reference checks, the original 296/311 full run and 299/311 combined post-correction passes with 12 timeouts.

Primary code is `src/domain/logic/targetDamage.ts`, `damageCalc.ts`, `buildOptimizerCore.ts`, `buildOptimizer.ts` and the optimizer worker pool. Existing guarantees include exact finite encounter comparisons, legal capacity and Forma checks, fixed-build scoring, correlated outcomes, bounded search quality checks and worker parity. The one-run historical benchmark returned 44/44 legal builds. That is not a latency guarantee.

## Proposed implementation phases

1. Capture repeatable production timings and CPU/heap profiles for representative weapon goals, cold and warm caches, Node and browser workers. Separate solver, candidate generation, normalization and scoring time. Record candidate and encounter counts.
2. Merge only exactly equivalent encounter states. Establish canonical state equality and retain probability mass and all status, critical, timing and pool fields. Compare against independent exhaustive fixtures before measuring savings.
3. Memoize deterministic encounter transitions and invariant damage calculations using complete keys. Measure cache hit rates, memory limits and invalidation. Reuse equivalent candidate evaluations without sharing across differing target or conditional settings.
4. Reduce allocation using compact probability distributions and reusable immutable representations. Prove numerical equivalence against the existing engine and boundary fixtures. Evaluate incremental scoring only where unaffected inputs can be proved invariant.
5. Consider mathematically sound pruning and bounded worker parallelism. Preserve legal candidates, objective ordering, deterministic tie breaks and exact mechanics. Keep sequential parity and memory-pressure tests.

## Acceptance criteria

- All existing optimizer assertions and original time limits pass, with no changes to mechanics or search quality to obtain a pass.
- Exact fixed-build and exhaustive oracle scores agree across existing fixtures, including mixed pools, critical/status correlation and rank-limited builds.
- Report median and p95 production latency, candidates, encounter counts, peak heap and cache behavior against current main on identical hardware. Report cold and warm worker timings separately.
- No material regression in representative production workflows, worker parity, legality or deterministic selection. Set numerical latency and memory budgets from measured baselines before accepting optimizations.
- Record remaining failures and environmental limits explicitly. This workstream does not authorize merging or deployment.

## All 14 historical cases

These are the original workspace results, which include changes beyond the current-main account overlay. The linked report supplies exact configurations, expected values, time limits and classifications. The current-main comparisons are reported separately.

| # | Test | Input | Historical base | Historical isolated current |
| --- | --- | --- | --- | --- |
| 1 | [keeps chained elemental and critical-status transitions in mixed-defense TTK](src/domain/logic/__tests__/buildOptimizer.test.ts#L7180) | Tenet Envoy | failed, 3.102 s — expected 20.566265060240962 to be close to 6.1705770450221955, received difference is 14.395688015218767, but expected 5e-9. | passed, 96.440 s. |
| 2 | [matches the exhaustive finite-encounter optimum for a five-mod legal subset](src/domain/logic/__tests__/buildOptimizer.test.ts#L7590) | Synthetic rifle | passed, 1.376 s. | failed, 47.296 s — Vitest timeout stack-trace placeholder. |
| 3 | [matches exhaustive joint Expected TTK mod-and-Arcane optima across eight weapon attack profiles including partial Galvanized stacks](src/domain/logic/__tests__/buildOptimizer.test.ts#L7928) | Eight catalog profiles, including Perigale Prime, Cedo, Phantasma Prime, Acrid, Gram Prime, Vasto Prime | passed, 79.127 s. | failed, 4353.782 s — Vitest timeout stack-trace placeholder. |
| 4 | [finds a coordinated mod-and-Arcane move exposed by the full-pool audit](src/domain/logic/__tests__/buildOptimizer.test.ts#L10190) | Braton Prime | failed, 26.302 s — expected [ 'Thermite Rounds', 'Heavy Caliber' ] to include 'Galvanized Chamber'. | failed, 399.235 s — Vitest timeout stack-trace placeholder. |
| 5 | [matches seeded rank-limited joint mod, Arcane, and one-Forma Expected TTK optima](src/domain/logic/__tests__/buildOptimizer.test.ts#L10641) | Braton Prime, Lex Prime, Cedo, Broken War | passed, 191.147 s. | failed, 4485.919 s — Vitest timeout stack-trace placeholder. |
| 6 | [matches a seeded six-mod, three-slot rank-limited Expected TTK and five-second DPS oracle across weapon classes](src/domain/logic/__tests__/buildOptimizer.test.ts#L11345) | Braton Prime, Lex Prime, Cedo, Broken War | failed, 0.029 s — debugEvaluateFixedWindowDps is not a function. | passed, 1279.671 s. |
| 7 | [matches seeded five-mod, five-slot R1-owned Expected TTK oracles across weapon classes](src/domain/logic/__tests__/buildOptimizer.test.ts#L11619) | Braton Prime, Lex Prime, Cedo, Broken War | passed, 372.491 s. | failed, 1758.046 s — Vitest timeout stack-trace placeholder. |
| 8 | [matches seeded Cedo and Broken War five-mod, five-slot R1-R2-owned Expected TTK oracles](src/domain/logic/__tests__/buildOptimizer.test.ts#L11983) | Cedo, Broken War | passed, 24.882 s. | failed, 2478.022 s — Vitest timeout stack-trace placeholder. |
| 9 | [matches seeded five-mod, five-slot mixed R1-R3-owned Expected TTK oracles across weapon classes](src/domain/logic/__tests__/buildOptimizer.test.ts#L12166) | Braton Prime, Lex Prime | passed, 62.119 s. | failed, 2645.866 s — Vitest timeout stack-trace placeholder. |
| 10 | [matches seeded four-mod, four-slot owned-rank Expected TTK and 5s DPS oracles across weapon classes](src/domain/logic/__tests__/buildOptimizer.test.ts#L12538) | Braton Prime, Lex Prime, Cedo, Broken War | failed, 0.041 s — debugEvaluateFixedWindowDps is not a function. | failed, 1329.774 s — Vitest timeout stack-trace placeholder. |
| 11 | [matches a seeded five-mod, four-slot owned-rank Expected TTK and 5s DPS oracle across weapon classes](src/domain/logic/__tests__/buildOptimizer.test.ts#L12778) | Braton Prime, Lex Prime, Cedo, Broken War | failed, 0.046 s — debugEvaluateFixedWindowDps is not a function. | failed, 3442.994 s — Vitest timeout stack-trace placeholder. |
| 12 | [matches a seeded six-mod, four- and five-slot R1-owned Expected TTK and 5s DPS oracle across weapon classes](src/domain/logic/__tests__/buildOptimizer.test.ts#L13018) | Braton Prime, Lex Prime, Cedo, Broken War | failed, 0.045 s — debugEvaluateFixedWindowDps is not a function. | failed, 14308.409 s — Vitest timeout stack-trace placeholder. |
| 13 | [matches a seeded exhaustive three-slot joint mod-and-Arcane oracle for 5s Avg DPS](src/domain/logic/__tests__/buildOptimizer.test.ts#L13866) | Braton Prime, Lex Prime, Cedo, Broken War | failed, 0.002 s — debugEvaluateFixedWindowDps is not a function. | failed, 2305.588 s — Vitest timeout stack-trace placeholder. |
| 14 | [matches seeded rank-limited joint mod, Arcane, and one-Forma 5s Avg DPS optima](src/domain/logic/__tests__/buildOptimizer.test.ts#L14018) | Braton Prime, Lex Prime, Cedo, Broken War | failed, 0.002 s — debugEvaluateFixedWindowDps is not a function. | failed, 2289.272 s — Vitest timeout stack-trace placeholder. |

## Production workflow measurements

The [production comparison](docs/account-production-benchmark-comparison.md) records three runs per tree for Braton Prime and Cedo Burst. Both trees produced the same legal builds, Arcane selections and scores. Braton rifle median was 26.825 s on main and 26.959 s on the candidate. The energy-gated case was 26.697 s and 26.218 s. Cedo shotgun was 26.332 s and 23.774 s, and its glaive attack was 17.121 s and 16.864 s. Small sample sizes limit inference.

Peak process RSS was 1,881,116 / 1,875,936 KiB for Braton and 1,363,264 / 1,378,160 KiB for Cedo, in main/candidate order. An initial single-run Cedo measurement had a larger difference, which the repeat did not reproduce. These process peaks include catalog initialization. The current benchmark does not report encounter candidate counts, so additional instrumentation is required for exact count attribution. Optimizer and damage source remain identical to main. A Braton Expected TTK production attempt reached the external 300-second watchdog on both trees and remains inconclusive.

The candidate's five-mod test timed out against its original five-second limit on both trees. Tenet Envoy produced 5.536461636 s against the 6.170577045 s reference on both. Bounded Braton coordinated, Cedo/Broken War and fixed-window oracle comparisons reached their external cutoffs on both trees. Their completed results remain unknown. See [current-main comparison](docs/account-main-optimizer-comparison.md) and the 14-case historical table above.

## Measurable follow-up gates

Use original assertions and time limits for correctness acceptance. Require exact fixed-build and probability-transition parity on the existing fixtures before enabling any new merging or caching. For production performance, collect at least five cold and five warm runs per representative workflow on the same machine, including browser Worker runs. Record median, p95, peak heap/RSS, encounter and candidate counts, cache hits and evictions. Investigate any sustained latency or memory increase above 10% against the measured main baseline before release. This is a proposed engineering gate, not a result of the current three-run sample.
