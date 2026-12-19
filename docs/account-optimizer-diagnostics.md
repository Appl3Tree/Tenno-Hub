# Account acceptance optimizer diagnostics

## Current result

After the corrections, 299 of 311 cases passed across isolated and checkpointed runs. Twelve exceeded their unchanged original time limits. This is a combined result, and no single post-correction full-suite run passed. The [individual report](account-optimizer-final-results.md) lists all 14 originally unresolved cases, including baseline comparisons.

The complete 311-case optimizer run finished with 296 passes and 15 failures under four concurrent workers. Thirteen failures and one pass correspond to the 14 previously unresolved cases. The complete run preceded the Tenet Envoy snapshot and equal-event rounding corrections. It is not a post-correction full-suite pass.

The other 295 cases were replayed in three checkpointed shards. They passed 292/295 on the first post-correction run. All three timing failures passed in separate rechecks. The exact mixed-defense neighborhood passed in 536.501 seconds versus 4.792 seconds on the clean base, under its 600-second limit. The five-slot fixed-window case passed in 4.524 seconds versus an unavailable base export. Soma Prime passed in 1,418.079 seconds versus a base numerical failure at 14.113 seconds. The latter timings cannot establish a like-for-like speed ratio. The [individual report](account-optimizer-final-results.md) covers the original 14 cases.

The [individual case report](account-optimizer-final-results.md) records the clean-base replay, full-run outcome and isolated current result. The latter uses the original timeout and assertions. Results are checkpointed in `.tmp/account-optimizer-acceptance/results.jsonl`. Resume with `node scripts/runAccountOptimizerAcceptance.mjs`. A completed failure is retained; a fresh source fingerprint or explicitly archived checkpoint is necessary to recheck it.

## Numerical investigation

The Tenet Envoy fixed legal build scored 6.170577045 seconds in the historical model, 6.804692454 after exact pool-history handling, and 5.536461636 after shared on-kill cadence handling. The current test checks that fixed build and compares the optimizer with the updated reference. The isolated test passed. This is a model-specific snapshot correction, with unchanged precision.

The Cedo joint-oracle mismatch was 34.99999999999995 versus 34.99999999999999 seconds. Instrumentation found 85 histories ending at the same 35-second event. The encounter engine now returns the common event time directly when all retained histories die at that event. Distinct event times retain probability weighting. The damage and target tests passed 616/616, including an added common-event regression.

## Performance investigation

The five-mod synthetic rifle exceeded its unchanged five-second timeout in an isolated 47.296-second run. The test enumerates legal ordered builds and evaluates a three-slot optimizer result against an exhaustive oracle. A CPU profile identified exact pool-history merging and status tick processing as the main costs. Of 33,351 samples, 11,902 were in `mergeEncounterPoolStates`, 3,159 in `encounterPoolStateKey`, and 3,094 in `applyEncounterStatusTick`. Garbage collection accounted for 3,175 samples.

Historical replay passed at `d2f16f03` in 2.469 seconds and first failed at `6e2f9634` in 7.108 seconds. The latter retains correlated status histories. The change belongs to the independently accumulated Build Planner history on this branch. The clean merge base lacks the newer finite-scoring API, so its immediate export failure is not an equivalent performance measurement. Reverting the history would change the damage model. No search bounds, status mechanics, test timeouts or tolerances were relaxed.

The isolated Acceltra check previously passed in 7.98 seconds after a property-construction optimization, versus 31.46 seconds before. A syntax-tree comparison preserved all 170 property initializers and their order. The one-run Build Planner benchmark after the encounter correction returned 44/44 legal builds. Timing under concurrent load is not a browser Worker latency measurement.

## Interpretation

Vitest timeouts cannot interrupt synchronous JavaScript immediately. A case can report a duration well beyond its configured limit while the computation unwinds. Such a result has no verified solver outcome. Base replays use the same current test source, dependencies and single-thread worker settings. Missing exports in the old base are recorded separately.

The clean merge base is `c7d80574715104bc2e62924e1caff46857488493`. Current HEAD is `c4a9e5d107b4063b48a385cd3883fa802b2ae5c5` plus the preserved working tree. The [release issues](account-release-issues.md) describe outstanding risks.
