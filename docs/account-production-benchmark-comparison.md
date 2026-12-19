# Production optimizer comparison

The clean main and account candidate use identical optimizer and damage source. These are production Auto Optimize calls in desktop Node, measured separately from exhaustive test-oracle runs. The Braton measurements preceded the final catalog identity correction, which did not change optimizer sources. The repeated Cedo comparison used the final candidate. Timings are observational and machine-load dependent.

| Workflow | Runs per tree | Main median / p95 (s) | Candidate median / p95 (s) | Same build, Arcane, score and legality |
| --- | --- | --- | --- | --- |
| Braton Prime · rifle · burst | 3 | 26.825 / 28.409 | 26.959 / 28.017 | Yes |
| Braton Prime · energy-gated Primary Overcharge · burst | 3 | 26.697 / 26.748 | 26.218 / 26.600 | Yes |
| Cedo · shotgun · burst | 3 | 26.332 / 29.917 | 23.774 / 24.009 | Yes |
| Cedo · shotgun glaive explosion · burst | 3 | 17.121 / 17.204 | 16.864 / 17.322 | Yes |


Process peak RSS for Braton Prime was 1881116 KiB on main and 1875936 KiB on the candidate. This includes the process and all cases.


Process peak RSS for Cedo was 1363264 KiB on main and 1378160 KiB on the candidate. This includes the process and all cases.

## Bounded Expected TTK attempt

- main: external 300-second watchdog stopped the process; inconclusive, wall 300.062 s.
- candidate: external 300-second watchdog stopped the process; inconclusive, wall 300.079 s.

The watchdog is a diagnostic process limit. Original optimizer test thresholds and search settings were unchanged. An interrupted run is not a passing result.

## Reproduction

From each isolated checkout, use the same installed dependencies and run

```powershell
node --import tsx scripts/benchmarkBuildOptimizer.ts --weapon="Braton Prime" --goal=burst --runs=3 --realistic
node --import tsx scripts/benchmarkBuildOptimizer.ts --weapon=Cedo --goal=burst --runs=3 --realistic
node --import tsx scripts/benchmarkBuildOptimizer.ts --weapon="Braton Prime" --goal=timeToKill --runs=1 --realistic
```

For process RSS and the checkpointed bounded TTK comparison, run `node .tmp/benchmark-account-short.mjs` in the original workspace. The raw local artifacts are in `.tmp/account-production-bench/` and `.tmp/account-production-short/`. These measurements do not establish browser Worker latency or global optimality.

The initial one-run Cedo peak RSS was 1,220,840 KiB on main and 1,377,988 KiB on the candidate. The three-run repeat above measured 1,363,264 and 1,378,160 KiB, respectively. The first difference was not reproduced at that magnitude. A single process peak is not a controlled heap attribution.

Run `node .tmp/benchmark-account-cedo-repeat.mjs` to resume the repeated Cedo measurements. Results are in `.tmp/account-production-repeat/`.
