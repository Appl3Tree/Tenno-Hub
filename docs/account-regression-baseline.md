# Regression baseline

## Current comparison · 2026-12-16

The clean base is `c4a9e5d107b4063b48a385cd3883fa802b2ae5c5` in the isolated account acceptance worktree. The current workspace includes independent Build Planner, Farming Planner and Tau changes. Test inventories differ.

| Check | Base | Current | Classification |
| --- | --- | --- | --- |
| Repository ESLint | 885 errors, 19 warnings | 835 errors, 13 warnings | No added or worsened file/rule groups after correcting the previously added hook diagnostics. Inherited failures remain. |
| Non-optimizer tests | 543 passed, 97 failed in the earlier base run | 1,138 passed across 68 files after the sparse-restore correction | Base failures include missing damage exports and pool assertions. Inventories differ. |
| Build | Missing damage exports on clean base | TypeScript and production build passed after the restore correction | Existing Vite large-chunk warning remains. |
| Optimizer | 106 passed, 14 failed across 120 cases | 293 passed, 6 failed, 12 incomplete in consolidated observations | See the diagnostics. The numerical assertion and finite oracle remain unresolved. |
| External data | Upstream integrity limitations | 13 NaN drop chances and one missing relic name | Strict check fails. Source validation and prerequisite audit pass. |

Full restore now preserves sparse inventory maps. A local profile round trip and rehydration passed after the fix. The account restore regression is covered in `progressPack.test.ts`.

## Historical comparison

## Latest comparison

The requested detached worktree is `account-acceptance-base worktree` at `c4a9e5d107b4063b48a385cd3883fa802b2ae5c5`. The working tree includes independent changes. The non-optimizer suite passed 1,143 tests across 74 files after adding test-local storage. TypeScript and production build passed. Repository lint reports 885 errors and 19 warnings on the base, and 838 errors and 15 warnings currently. The five added diagnostics are in pre-existing Tau and Portau work. See [lint groups](account-lint-baseline.md) and [optimizer diagnostics](account-optimizer-diagnostics.md) for remaining failures.

The comparison uses a clean archive of commit `c4a9e5d107b4063b48a385cd3883fa802b2ae5c5` and the current working tree. The working tree includes unrelated, pre-existing Build Planner, Farming Planner, Tau and other changes. Differences cannot all be attributed to account integration.

## Tests and builds

| Check | Clean base | Working tree | Classification |
| --- | --- | --- | --- |
| Non-optimizer tests | 543 passed, 97 failed across 52 files | 1,135 passed across 71 files | Base failures are in targetDamage.test.ts. The working tree includes Build Planner fixes and additional tests. |
| Production build | Fails on missing getHitDamageMultiplierOutcomes export | TypeScript and Vite pass | Base defect resolved in existing Build Planner work. |
| Development startup | Dependency scan reports missing getMagazineAttackPosition and getHitDamageMultiplierOutcomes exports | Local development and preview HTTP 200 at the configured base path | The base development server can serve HTML despite the dependency scan failure. |
| Repository ESLint | 885 errors, 19 warnings | 837 errors, 15 warnings | [File and rule comparison](account-lint-baseline.md). Inherited errors remain. |
| Optimizer | 106 passed, 14 failed across 120 cases | 293 passed, 6 failed, 12 incomplete across 311 cases in consolidated observations | See [case comparison](account-optimizer-regression.md) and [diagnostics](account-optimizer-diagnostics.md). The clean-base Acceltra pass became a timeout. Other unmatched cases cannot be directly compared. |

The clean base test output reports 79 missing getMagazineAttackPosition errors, nine missing getHitDamageMultiplierOutcomes errors and two distinct pool assertion messages. The working-tree damage suite passes. The base optimizer failures include the missing damage export. The test inventories differ, so aggregate counts are not a direct measure of improvement.

## Lint disposition

The diagnostic comparison found 56 removed and four added findings by file, rule and message. The additions are two set-state-in-effect errors in the pre-existing Tau chart view and two hook dependency warnings in the pre-existing Portau solver. Their behavior needs review with the owners of those changes. The account integration’s scoped lint passes.

Repository-wide lint still fails and cannot certify a clean release. Existing unrelated failures remain visible. Resolve the inherited file and rule groups in [the comparison](account-lint-baseline.md) and review the four added findings before release. No rules were suppressed.
