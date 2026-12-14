# Farming Planner validation

Updated: 2026-12-14
Baseline commit: `fd9ed14507fffdf05e1a8122ea4a36a42b3db426`

## Acceptance matrix

| Area | Required evidence | Status |
| --- | --- | --- |
| Rhino/Rhino Prime exact component blueprints and relic rewards | Synthetic regression for all three parts; requirement and Relic Planner agreement | Baseline defect reproduced; regression currently characterizes old behavior; corrected expectations pending |
| Output ownership and blueprint-only ownership | Shared resolver tests | Pending |
| Trumna, direct-drop parts, Forma, Aklex, alternate resource routes, reusable blueprint and batch yields | Recipe/acquisition fixtures | Pending |
| Multi-goal inventory allocation, shared stock, batches and pending crafts | Pure-engine tests | Pending |
| Official/AlecaFrame/Wiki conflict and semantic deduplication | Synthetic source fixtures and integrity audit | Pending |
| Exact-ID relic matching, refinement and vaulted-but-owned relics | Relic catalog tests | Pending |
| Progression access, accessibility and spoiler independence | Settings persistence and recommendation tests | Pending |
| AlecaFrame import coverage, idempotence and migration | Synthetic tests plus local-only aggregate replay | Existing importer replay succeeded with partial coverage; broader migration tests pending |
| Refresh with/without archive, idempotence, corrupt input and rollback | CLI integration tests | Pending |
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

## Baseline run policy

Do not alter existing validation thresholds to hide baseline defects. Keep upstream data failures separate from generated-data integrity. Re-run all checks after implementation and report inherited failures separately from regressions.

## Final acceptance evidence

Add exact commands, pass/fail status, elapsed time and known limits for the final clean suite, build, lint, source and data audits, generator idempotence/rollback, migration fixtures, small-case allocation oracle, and desktop/mobile UI review. A stopped or partial run is never recorded as a pass.
