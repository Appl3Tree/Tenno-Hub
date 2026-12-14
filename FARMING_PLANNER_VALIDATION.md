# Farming Planner validation

Updated: 2026-12-14
Baseline commit: `fd9ed14507fffdf05e1a8122ea4a36a42b3db426`
Current branch base: `origin/main` at `eaaafe20` (latest commit adds benchmark fixtures only)

## Acceptance matrix

| Area | Required evidence | Status |
| --- | --- | --- |
| Rhino/Rhino Prime exact component blueprints and relic rewards | Synthetic regression for all three parts; requirement and Relic Planner agreement | Exact graph and blueprint labels pass for all three parts; exact reward-ID relic matching and planner agreement remain pending |
| Output ownership and blueprint-only ownership | Shared resolver tests | Distinct exact-ID persistence/migration passes; inventory-aware shared resolver pending M3 |
| Trumna, direct-drop parts, Forma, Aklex, alternate resource routes, reusable blueprint and batch yields | Recipe/acquisition fixtures | M1 nested recipe, direct-drop identity, blueprint reuse flag, batch yield and aggregate-count fixtures pass; broader cases pending |
| Multi-goal inventory allocation, shared stock, batches and pending crafts | Pure-engine tests | Pending |
| Official/AlecaFrame/Wiki conflict and semantic deduplication | Synthetic source fixtures and integrity audit | Pending |
| Exact-ID relic matching, refinement and vaulted-but-owned relics | Relic catalog tests | Pending |
| Progression access, accessibility and spoiler independence | Settings persistence and recommendation tests | Pending |
| AlecaFrame import coverage, idempotence and migration | Synthetic tests plus local-only aggregate replay | Existing user-save importer replay remains partial; local exact-path model replay passed; output/blueprint IDs survive migration and backup round-trip |
| Refresh with/without archive, idempotence, corrupt input and rollback | CLI integration tests | Synthetic path, schema, corruption, idempotence and rollback tests pass; installed archive refresh is idempotent, and the CLI's absent-archive path exits successfully without changing public data |
| Responsive browser journeys, light/dark, mobile | In-app browser session | Pending |
| Full regression, build, lint and dataset integrity | Clean branch release checks | Pending |

## Milestone 0 command log

| Command | Result | Notes |
| --- | --- | --- |
| `npm ci --no-audit --no-fund` | Pass | 311 locked packages installed. |
| First `npm test` | Inconclusive / interrupted | Early failures in `worldStateCache.test.ts`, `damageCalc.test.ts` (4) and `targetDamage.test.ts`; no final summary. The run overlapped a writing audit. |
| `npx vitest run --reporter=dot` | Inconclusive / stopped | Clean rerun advanced with multiple failure markers but did not emit a summary after about 20 minutes of CPU time; one worker used about 1.8 GB. Stopped to bound resources. Retry at final acceptance with bounded workers. |
| `npm run build` | Pass | `tsc -b`; Vite 19.05s, 999 modules; 408.68 kB optimizer Worker; existing large-chunk warning. |
| `npm run validate:sources` | Pass | No source validation errors. |
| `npm run validate:external-data` | Fail (upstream baseline) | 13 NaN chance fields in WFCD `all.slim` and one relic record with a missing `relicName`; no threshold changes. |
| `npm run validate:data-snapshot` | Pass | 22 generated JSON snapshots. |
| `npm run audit:prerequisites` | Pass | 162 entries; no unresolved references or cycles. |
| `npm run audit:unknown-sources` | Pass with generated output | Aggregate coverage: 24,528 catalog rows; 21,831 displayable; 14,229 with acquisition; 10,299 without; 9,895 displayable without; 342 placeholder blueprints; 6 zero-source recipes; 24 coarse mappings. The command wrote two generated audit files; both were restored. |
| Focused ESLint (18 related files) | Fail (existing baseline) | 288 errors and 3 warnings, mainly `@typescript-eslint/no-explicit-any`. |
| `git diff --check` | Pending | Run after checkpoint files are staged. |

The first `npm test -- --reporter=dot` attempt was invalid because npm treated the option as configuration and Vite could not create `.vite-temp` in the sandbox. A plain full run overlapped a writing audit and was inconclusive. A later clean direct Vitest run consumed substantial CPU/memory without reaching a summary and was stopped. Milestone 0 is blocked on obtaining a complete report; do not call either run a pass.

## Milestone 1 validation on rebased branch

| Command | Result | Notes |
| --- | --- | --- |
| Focused Vitest: `progressPack.test.ts`, `alecaFrameCrafting.test.ts`, `alecaFrameArchive.test.ts`, `farmingPlannerIdentity.test.ts` | Pass, 23 tests / 4 files | Covers exact Rhino part links, exact result-linked WeaponParts blueprint naming, category identities, direct-drop classification, batch yields, blueprint reuse, migration and archive rollback. |
| Strict script TypeScript check | Pass | `alecaFrameCatalog.ts`, `alecaFrameCrafting.ts`, `alecaFrameArchive.ts`, CLI and focused tests. |
| `npm run build` | Pass | `tsc -b`; Vite 16.24s, 1,002 modules; existing >500 kB chunk warning. |
| `npm run refresh:alecaframe` | Pass / unchanged | 20,260 exact-path items, 1,326 recipes, zero warnings; generated data remains ignored and local-only. |
| `npm run validate:sources` | Pass | No source validation errors. |
| `npm run validate:data-snapshot` | Pass | 22 generated JSON snapshots. |
| `npm run audit:prerequisites` | Pass | 163 entries; no unresolved references/cycles. |
| CRLF-aware staged diff check | Pass | `git -c core.whitespace=cr-at-eol diff --cached --check`. |

The full suite remains unverified because Milestone 0 did not produce a bounded complete report. The final acceptance milestone must retry it with constrained workers and distinguish inherited baseline failures from regressions.

## Baseline run policy

Do not alter existing validation thresholds to hide baseline defects. Keep upstream data failures separate from generated-data integrity. Re-run all checks after implementation and report inherited failures separately from regressions.

## Final acceptance evidence

Add exact commands, pass/fail status, elapsed time and known limits for the final clean suite, build, lint, source and data audits, generator idempotence/rollback, migration fixtures, small-case allocation oracle, and desktop/mobile UI review. A stopped or partial run is never recorded as a pass.
