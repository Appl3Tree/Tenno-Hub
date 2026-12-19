# Current-main optimizer comparison

Main and candidate both use `c76cedf4` optimizer sources and the same installed dependencies. The main and candidate tests were run sequentially using one Vitest thread worker. Original test thresholds and assertions were unchanged. External cutoffs are inconclusive, never passes. The five-mod result used the default fork worker on both trees.

| Case | Main | Candidate | Interpretation |
| --- | --- | --- | --- |
| Five-mod synthetic rifle | 40.117 s, timeout | 40.685 s, timeout | Inherited five-second limit failure. One sample each. |
| Tenet Envoy mixed defenses | failed, 104.163 s | failed, 102.659 s | Same inherited numerical reference mismatch, 5.536461636 vs 6.170577045. |
| Braton coordinated mod and Arcane | External cutoff 90 s | External cutoff 90 s | Both bounded runs inconclusive. Original longer test limits remain unchanged. |
| Cedo / Broken War five-slot R1–R2 | External cutoff 90 s | External cutoff 90 s | Both bounded runs inconclusive. Original longer test limits remain unchanged. |
| Three-slot joint fixed-window DPS | External cutoff 90 s | External cutoff 90 s | Both bounded runs inconclusive. Original longer test limits remain unchanged. |

## Reproduction

In each checkout, run the following command with the same dependency installation and one worker. The external watchdog used for the bounded comparisons stopped the process after 120 seconds for Tenet and 90 seconds for the other three cases. The watchdog did not change the Vitest timeout.

```powershell
node node_modules/vitest/vitest.mjs run src/domain/logic/__tests__/buildOptimizer.test.ts --testNamePattern 'matches the exhaustive finite-encounter optimum for a five-mod legal subset' --maxWorkers=1 --reporter=json --outputFile <output.json>
node node_modules/vitest/vitest.mjs run src/domain/logic/__tests__/buildOptimizer.test.ts --testNamePattern 'keeps chained elemental and critical-status transitions in mixed-defense TTK' --pool=threads --maxWorkers=1 --reporter=json --outputFile <output.json>
node node_modules/vitest/vitest.mjs run src/domain/logic/__tests__/buildOptimizer.test.ts --testNamePattern 'finds a coordinated mod-and-Arcane move exposed by the full-pool audit' --pool=threads --maxWorkers=1 --reporter=json --outputFile <output.json>
node node_modules/vitest/vitest.mjs run src/domain/logic/__tests__/buildOptimizer.test.ts --testNamePattern 'matches seeded Cedo and Broken War five-mod, five-slot R1-R2-owned Expected TTK oracles' --pool=threads --maxWorkers=1 --reporter=json --outputFile <output.json>
node node_modules/vitest/vitest.mjs run src/domain/logic/__tests__/buildOptimizer.test.ts --testNamePattern 'matches a seeded exhaustive three-slot joint mod-and-Arcane oracle for 5s Avg DPS' --pool=threads --maxWorkers=1 --reporter=json --outputFile <output.json>
```

The local checkpoint and logs are in `.tmp/account-main-comparison/`. These measurements compare the same main test source. The historical 14-case report used the older workspace and is not an account-only comparison.

## Production workflow comparison

The [production benchmark report](account-production-benchmark-comparison.md) compares actual Auto Optimize calls for Braton Prime and Cedo. The three-run samples returned identical legal selections and scores. A separate Braton Expected TTK attempt reached the external 300-second watchdog on both trees. Candidate evaluation counters were unavailable in the benchmark output, so no exact count claim is made.
