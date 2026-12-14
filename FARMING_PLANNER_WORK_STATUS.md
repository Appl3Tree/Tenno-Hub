# Farming Planner overhaul work status

Updated: 2026-12-14

## Current checkpoint

- Branch: `codex/farming-planner-overhaul`, rebased onto `origin/main` at `eaaafe20`.
- Working directory: isolated Codex worktree. The original checkout has extensive pre-existing changes and was left untouched.
- Current milestone: **Milestone 0 — blocked; Milestone 1 — complete; Milestone 2 — active**.
- Exact task: normalize acquisition routes from official tables, local AlecaFrame evidence, relic rewards and verified supplements with exact reward IDs and source context.
- Next exact task: map existing acquisition adapters to source identities and chance semantics, then add the versioned route adapter and exact-ID relic lookup without collapsing rotations, variants, stages or refinement.

## Milestones

| Milestone | Status | Evidence / next step |
| --- | --- | --- |
| 0. Reproduce failures and establish baseline | Blocked | Repository/source/archive audits and validation are recorded. Two full-suite attempts failed to produce a summary; the clean run was stopped after about 20 minutes of CPU time and 1.8 GB worker memory, with failure markers. Retry at final validation with a bounded worker strategy. |
| 1. Canonical items, recipes and inventory migration | Complete | Versioned exact-path schema, full local item-category and root/nested recipe normalizer, corrected public recipe identity, unchanged persisted IDs and distinct item/blueprint migration coverage. Focused tests and build pass. |
| 2. Acquisition ingestion and reconciliation | Active | Normalize official tables, local AlecaFrame evidence, relics and verified supplements with provenance and semantic contexts. |
| 3. Shared inventory-aware requirements engine | Pending | Replace duplicated expansion with one deterministic multi-goal allocation model. |
| 4. Farming Planner and progression UX | Pending | Make overlap the default and connect recommendations to progression and spoiler settings. |
| 5. Acceptance, regression and delivery | Pending | Full checks and browser journeys; open a draft review when ready. Do not merge or deploy to main without user authorization. |

## Baseline evidence

- The supplied audit and goal documents were read in full before implementation.
- The original M0 baseline ran at `fd9ed145`; the active branch now includes current `origin/main` through `eaaafe20`.
- Local AlecaFrame archive integrity/schema results and deterministic Rhino Prime reproduction are in `FARMING_PLANNER_DATA_AUDIT.md`.
- The personal save was replayed only in memory. Only aggregate privacy-safe counts are retained; no per-item identity, ownership quantity, rank, identifier or fingerprint is recorded.
- `npm ci --no-audit --no-fund`: passed (311 packages).
- `npm run build`: passed (`tsc -b`; Vite 19.05s, 999 modules; existing large-chunk warning; optimizer Worker 408.68 kB).
- `npm run validate:sources`, `npm run validate:data-snapshot` (22 snapshots), and `npm run audit:prerequisites` (162 entries, no unresolved references/cycles): passed.
- `npm run validate:external-data`: failed on 13 upstream NaN drop chances and one relic row without `relicName`; thresholds were not changed.
- `npm run audit:unknown-sources`: completed with aggregate baseline recorded in validation docs; it writes generated reports, which were restored immediately afterward.
- Focused ESLint over 18 catalog/requirements/relic/store files: failed on 288 errors and 3 warnings, mainly existing explicit-`any` violations.
- Two full-suite attempts did not produce a final Vitest summary. The first showed early failures in `worldStateCache.test.ts`, `damageCalc.test.ts` (4) and `targetDamage.test.ts`, then was interrupted while a generated audit wrote files. The clean `npx vitest run --reporter=dot` attempt progressed with failure markers but ran for about 20 minutes of CPU time with a 1.8 GB worker and no summary; it was stopped to bound resource use. Both are inconclusive, not complete suite results. Final validation must retry with a bounded worker strategy.
- Milestone 1 local archive refresh is idempotent at 20,260 exact-path items, 1,326 recipes and zero warnings. Its output is ignored under `.local-data/alecaframe/`; no archive-derived dataset is committed.
- Rebased Milestone 1 checks on code-identical `57427705` (latest base adds benchmark fixtures only): 23 focused tests passed; strict script TypeScript passed; production build passed (Vite 16.24s, 1,002 modules; existing large-chunk warning); source validation, 22 generated snapshots and prerequisite audit passed.
- The Rhino exact component/blueprint graph is now covered by positive expectations. Exact relic reward-ID matching remains Milestone 2 work; the shared allocation resolver remains Milestone 3 work.

## Privacy and source-rights boundary

The original archive and personal save stay local. This branch may contain ingestion code and aggregate diagnostics only. Do not commit the archive, decrypted inventory, per-record paths, personal quantities/ranks/fingerprints, or an AlecaFrame-derived runtime dataset until redistribution permission is established. Public catalog generation must continue to work without AlecaFrame and from permitted sources.

## Context recovery

Read this file first, inspect git status and the latest commit, then resume the exact Milestone 2 task above. Supporting detail lives in the other four `FARMING_PLANNER` documents; do not repeat completed baseline measurements without new evidence. Milestone 0 remains blocked until the full test suite produces a bounded complete report.
