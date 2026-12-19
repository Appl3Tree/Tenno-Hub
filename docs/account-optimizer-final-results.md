# Optimizer acceptance cases

All cases are in [buildOptimizer.test.ts](../src/domain/logic/__tests__/buildOptimizer.test.ts). Base is `c7d80574715104bc2e62924e1caff46857488493`, current HEAD is `c4a9e5d107b4063b48a385cd3883fa802b2ae5c5` plus the preserved working tree. The base replays the then-current test source using the same installed dependencies and one thread. Case 1's reference was subsequently corrected, and some new APIs do not exist on the base. The full run used four concurrent workers, before the exact-single-event correction. Isolated runs use one worker and unchanged test timeouts. Vitest checks elapsed time after synchronous callbacks return, so a timeout can follow successful assertions. The test is still failed.

## 1. [keeps chained elemental and critical-status transitions in mixed-defense TTK](../src/domain/logic/__tests__/buildOptimizer.test.ts#L7180)

- Input: Tenet Envoy. Expected: Updated fixed-build reference of 5.536461636 seconds and optimizer agreement.
- Configuration: Tenet Envoy Rocket Explosion, Corpus, 2M health / 500k shields / 500k overguard / 300 armor, realistic conditionals, eight slots and at most three Forma.
- Base replay: failed, 3.102 s — expected 20.566265060240962 to be close to 6.1705770450221955, received difference is 14.395688015218767, but expected 5e-9.
- Full current run: failed, 113.204 s — expected 5.5364616360177585 to be close to 6.1705770450221955, received difference is 0.634115409004437, but expected 5e-9.
- Original timeout: 120.000 s.
- Isolated current: passed, 96.440 s.
- Solver outcome: test completed and its assertions passed.
- Classification: corrected model snapshot. Exact-pool history and shared on-kill cadence changed the fixed legal build from 6.170577045 to 6.804692454 to 5.536461636 seconds; the current assertion also scores that fixed build. The base replay returned 20.566265060 seconds.

## 2. [matches the exhaustive finite-encounter optimum for a five-mod legal subset](../src/domain/logic/__tests__/buildOptimizer.test.ts#L7590)

- Input: Synthetic rifle. Expected: TTK and DPS equal the exhaustive three-slot optimum; timeout.
- Configuration: Synthetic rifle, five one-rank mods, three slots, no Forma, Grineer with 30k health / 80k shields / 2,400 armor. Ordered legal permutations are enumerated.
- Base replay: passed, 1.376 s.
- Full current run: failed, 56.560 s — Test timed out in 5000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 5.000 s.
- Isolated current: failed, 47.296 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: unresolved performance failure. Original 5-second timeout. Historical bisection first observed failure at `6e2f9634` after `d2f16f03` passed in 2.469 seconds. Correlated status histories are retained for accuracy.

## 3. [matches exhaustive joint Expected TTK mod-and-Arcane optima across eight weapon attack profiles including partial Galvanized stacks](../src/domain/logic/__tests__/buildOptimizer.test.ts#L7928)

- Input: Eight catalog profiles, including Perigale Prime, Cedo, Phantasma Prime, Acrid, Gram Prime, Vasto Prime. Expected: TTK and DPS equal the joint exhaustive oracle.
- Configuration: Eight profiles: Perigale Prime, Cedo Glaive Radial, Phantasma Prime Plasma Bomb Explosion, Acrid, Gram Prime Heavy Slam, Vasto Prime Incarnon, and two Cedo Normal Attack targets. Three to five slots with partial Arcane ranks. Exact mod lists, pools and stacks are in the linked fixture.
- Base replay: passed, 79.127 s.
- Full current run: failed, 4055.581 s — Cedo: optimizer TTK should match the exhaustive legal subset: expected 34.99999999999995 to be 34.99999999999999 // Object.is equality.
- Original timeout: 300.000 s.
- Isolated current: failed, 4353.782 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: Cedo equal-event rounding corrected in the encounter engine. All 85 instrumented near-35-second histories ended at 35 seconds. The prior exact-equality mismatch was 34.99999999999995 versus 34.99999999999999.

## 4. [finds a coordinated mod-and-Arcane move exposed by the full-pool audit](../src/domain/logic/__tests__/buildOptimizer.test.ts#L10190)

- Input: Braton Prime. Expected: Galvanized Chamber and Primary Bulwark; TTK equals oracle.
- Configuration: Braton Prime, two slots, Thermite Rounds / Heavy Caliber / Galvanized Chamber, full compatible Arcane pool, realistic Grineer 100k health / 3,000 armor.
- Base replay: failed, 26.302 s — expected [ 'Thermite Rounds', 'Heavy Caliber' ] to include 'Galvanized Chamber'.
- Full current run: failed, 507.160 s — Test timed out in 120000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 120.000 s.
- Isolated current: failed, 399.235 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: isolated timeout at the original limit. The test callback is synchronous. Vitest checks elapsed time after the callback returns, and the timeout stack originates in that check. The assertions completed without throwing, while the test remains failed for runtime.

## 5. [matches seeded rank-limited joint mod, Arcane, and one-Forma Expected TTK optima](../src/domain/logic/__tests__/buildOptimizer.test.ts#L10641)

- Input: Braton Prime, Lex Prime, Cedo, Broken War. Expected: Rank-limited TTK and DPS equal oracle within one Forma.
- Configuration: Seed 20261125, Braton Prime / Lex Prime / Cedo / Broken War, two slots, rank-limited mods and Arcanes, one Forma.
- Base replay: passed, 191.147 s.
- Full current run: failed, 4579.452 s — Test timed out in 900000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 900.000 s.
- Isolated current: failed, 4485.919 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: isolated timeout at the original limit. The test callback is synchronous. Vitest checks elapsed time after the callback returns, and the timeout stack originates in that check. The assertions completed without throwing, while the test remains failed for runtime.

## 6. [matches a seeded six-mod, three-slot rank-limited Expected TTK and five-second DPS oracle across weapon classes](../src/domain/logic/__tests__/buildOptimizer.test.ts#L11345)

- Input: Braton Prime, Lex Prime, Cedo, Broken War. Expected: Rank-limited TTK and five-second DPS equal oracle.
- Configuration: Seed 20261137, Braton Prime / Lex Prime / Cedo / Broken War, six-mod pool, three slots, rank-limited TTK and five-second DPS.
- Base replay: failed, 0.029 s — debugEvaluateFixedWindowDps is not a function.
- Full current run: passed, 1042.662 s.
- Original timeout: 2400.000 s.
- Isolated current: passed, 1279.671 s.
- Solver outcome: test completed and its assertions passed.
- Classification: full-run pass.

## 7. [matches seeded five-mod, five-slot R1-owned Expected TTK oracles across weapon classes](../src/domain/logic/__tests__/buildOptimizer.test.ts#L11619)

- Input: Braton Prime, Lex Prime, Cedo, Broken War. Expected: Five-slot owned-rank TTK and DPS equal oracle.
- Configuration: Seed 20261136, Braton Prime / Lex Prime / Cedo / Broken War, five mods and five slots, R1 ownership.
- Base replay: passed, 372.491 s.
- Full current run: failed, 1957.408 s — Test timed out in 900000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 900.000 s.
- Isolated current: failed, 1758.046 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: isolated timeout at the original limit. The test callback is synchronous. Vitest checks elapsed time after the callback returns, and the timeout stack originates in that check. The assertions completed without throwing, while the test remains failed for runtime.

## 8. [matches seeded Cedo and Broken War five-mod, five-slot R1-R2-owned Expected TTK oracles](../src/domain/logic/__tests__/buildOptimizer.test.ts#L11983)

- Input: Cedo, Broken War. Expected: Cedo and Broken War TTK and DPS equal oracle.
- Configuration: Seed 20261155, Cedo / Broken War, five mods and five slots, R1–R2 ownership.
- Base replay: passed, 24.882 s.
- Full current run: failed, 2598.748 s — Test timed out in 900000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 900.000 s.
- Isolated current: failed, 2478.022 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: isolated timeout at the original limit. The test callback is synchronous. Vitest checks elapsed time after the callback returns, and the timeout stack originates in that check. The assertions completed without throwing, while the test remains failed for runtime.

## 9. [matches seeded five-mod, five-slot mixed R1-R3-owned Expected TTK oracles across weapon classes](../src/domain/logic/__tests__/buildOptimizer.test.ts#L12166)

- Input: Braton Prime, Lex Prime. Expected: Mixed R1–R3 TTK and DPS equal oracle.
- Configuration: Seed 20261156, Braton Prime / Lex Prime, five mods and five slots, mixed R1–R3 ownership.
- Base replay: passed, 62.119 s.
- Full current run: failed, 2203.626 s — Test timed out in 1200000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 1200.000 s.
- Isolated current: failed, 2645.866 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: isolated timeout at the original limit. The test callback is synchronous. Vitest checks elapsed time after the callback returns, and the timeout stack originates in that check. The assertions completed without throwing, while the test remains failed for runtime.

## 10. [matches seeded four-mod, four-slot owned-rank Expected TTK and 5s DPS oracles across weapon classes](../src/domain/logic/__tests__/buildOptimizer.test.ts#L12538)

- Input: Braton Prime, Lex Prime, Cedo, Broken War. Expected: Four-slot TTK and five-second DPS equal oracle.
- Configuration: Seed 20261149, Braton Prime / Lex Prime / Cedo / Broken War, four mods and four slots, owned ranks.
- Base replay: failed, 0.041 s — debugEvaluateFixedWindowDps is not a function.
- Full current run: failed, 1115.795 s — Test timed out in 600000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 600.000 s.
- Isolated current: failed, 1329.774 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: isolated timeout at the original limit. The test callback is synchronous. Vitest checks elapsed time after the callback returns, and the timeout stack originates in that check. The assertions completed without throwing, while the test remains failed for runtime.

## 11. [matches a seeded five-mod, four-slot owned-rank Expected TTK and 5s DPS oracle across weapon classes](../src/domain/logic/__tests__/buildOptimizer.test.ts#L12778)

- Input: Braton Prime, Lex Prime, Cedo, Broken War. Expected: Five-mod four-slot TTK and five-second DPS equal oracle.
- Configuration: Seed 20261151, Braton Prime / Lex Prime / Cedo / Broken War, five mods and four slots, owned ranks.
- Base replay: failed, 0.046 s — debugEvaluateFixedWindowDps is not a function.
- Full current run: failed, 3884.760 s — Test timed out in 900000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 900.000 s.
- Isolated current: failed, 3442.994 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: isolated timeout at the original limit. The test callback is synchronous. Vitest checks elapsed time after the callback returns, and the timeout stack originates in that check. The assertions completed without throwing, while the test remains failed for runtime.

## 12. [matches a seeded six-mod, four- and five-slot R1-owned Expected TTK and 5s DPS oracle across weapon classes](../src/domain/logic/__tests__/buildOptimizer.test.ts#L13018)

- Input: Braton Prime, Lex Prime, Cedo, Broken War. Expected: Four- and five-slot TTK and five-second DPS equal oracle.
- Configuration: Seed 20261153, Braton Prime / Lex Prime / Cedo / Broken War, six mods, four and five slots, R1 ownership.
- Base replay: failed, 0.045 s — debugEvaluateFixedWindowDps is not a function.
- Full current run: failed, 11080.292 s — Test timed out in 600000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 600.000 s.
- Isolated current: failed, 14308.409 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: isolated timeout at the original limit. The test callback is synchronous. Vitest checks elapsed time after the callback returns, and the timeout stack originates in that check. The assertions completed without throwing, while the test remains failed for runtime.

## 13. [matches a seeded exhaustive three-slot joint mod-and-Arcane oracle for 5s Avg DPS](../src/domain/logic/__tests__/buildOptimizer.test.ts#L13866)

- Input: Braton Prime, Lex Prime, Cedo, Broken War. Expected: Three-slot joint mod/Arcane five-second DPS equals oracle.
- Configuration: Seed 20261123, Braton Prime / Lex Prime / Cedo / Broken War, three slots, exhaustive joint mod/Arcane five-second DPS.
- Base replay: failed, 0.002 s — debugEvaluateFixedWindowDps is not a function.
- Full current run: failed, 2291.638 s — Test timed out in 300000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 300.000 s.
- Isolated current: failed, 2305.588 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: isolated timeout at the original limit. The test callback is synchronous. Vitest checks elapsed time after the callback returns, and the timeout stack originates in that check. The assertions completed without throwing, while the test remains failed for runtime.

## 14. [matches seeded rank-limited joint mod, Arcane, and one-Forma 5s Avg DPS optima](../src/domain/logic/__tests__/buildOptimizer.test.ts#L14018)

- Input: Braton Prime, Lex Prime, Cedo, Broken War. Expected: Rank-limited joint five-second DPS equals oracle within one Forma.
- Configuration: Seed 20261124, Braton Prime / Lex Prime / Cedo / Broken War, two slots, rank-limited joint mod/Arcane five-second DPS, one Forma.
- Base replay: failed, 0.002 s — debugEvaluateFixedWindowDps is not a function.
- Full current run: failed, 1770.577 s — Test timed out in 300000ms. If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"..
- Original timeout: 300.000 s.
- Isolated current: failed, 2289.272 s — Vitest timeout stack-trace placeholder.
- Solver outcome: synchronous assertions returned without throwing before the elapsed-time failure. The test remains failed.
- Classification: isolated timeout at the original limit. The test callback is synchronous. Vitest checks elapsed time after the callback returns, and the timeout stack originates in that check. The assertions completed without throwing, while the test remains failed for runtime.
