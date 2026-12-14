# Farming Planner overhaul work status

Updated: 2026-12-14

## Current checkpoint

- Branch: `codex/farming-planner-overhaul`, rebased onto `origin/main` at `eaaafe20`.
- Working directory: isolated Codex worktree. The original checkout has extensive pre-existing changes and was left untouched.
- Current milestone: **Milestone 0 — blocked; Milestones 1–3 — complete; Milestone 4 — active**.
- Exact task: reshape Farming into an overlap-first, explainable multi-goal planner with persisted accessibility and spoiler preferences.
- Next exact task: inspect the current Settings persistence contract, then add spoiler/accessibility controls and apply them consistently to source ranking and navigation.

## Milestones

| Milestone | Status | Evidence / next step |
| --- | --- | --- |
| 0. Reproduce failures and establish baseline | Blocked | Repository/source/archive audits and validation are recorded. Two full-suite attempts failed to produce a summary; the clean run was stopped after about 20 minutes of CPU time and 1.8 GB worker memory, with failure markers. Retry at final validation with a bounded worker strategy. |
| 1. Canonical items, recipes and inventory migration | Complete | Versioned exact-path schema, full local item-category and root/nested recipe normalizer, corrected public recipe identity, unchanged persisted IDs and distinct item/blueprint migration coverage. Focused tests and build pass. |
| 2. Acquisition ingestion and reconciliation | Complete with documented data gaps | Public exact-ID routes, source-family supplements, exact Relic reward IDs, local-only heterogeneous AlecaFrame normalization, same-context dedup, field-level priority reconciliation, provenance and dataset-wide gap reporting are implemented. The 42,746-route snapshot covers 2,697/5,998 displayable items; 3,294 displayable no-route items remain unclassified gaps and are not hidden or assigned synthetic routes. Four official-table comparisons are bounded samples, not corpus parity. |
| 3. Shared inventory-aware requirements engine | Complete | One deterministic exact-ID allocator now drives Requirements/Farming, Goals, Inventory reservations, item detail/Crafting Trees, and Relic Planner. A tiny exhaustive choice oracle and cross-feature regressions pass. Pending Foundry jobs are supported by the pure engine but the current persisted inventory/import model has no trustworthy job feed. |
| 4. Farming Planner and progression UX | Active | Set overlap as the default, explain source contribution and alternatives, separate source types, add persisted accessibility/spoiler settings, then review responsive light/dark/mobile behavior. |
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
- M2 public route generation has 42,746 exact-ID routes: 41,736 from 55,840 WFCD/Wiki rows, 581 explicit visible Overframe Market prices, and 429 exact maintainer item/source mappings after overlap filtering. Raw reward resolution is 42,246/55,840; 4,893 unmatched and 8,701 ambiguous labels remain unassigned. Exact-context reconciliation removes 510 duplicates and retains 68 same-priority probability conflicts as unknown. A corrected set intersection shows 2,697/5,998 displayable items with a route; 1,836 additional route IDs are non-displayable targets and 3,301 displayable items remain without routes. Of those no-route items, 7 have explicit unavailable evidence, 3,294 remain unclassified gaps and none are internal-only; all 4 internal-only catalog identities currently have routes. The first-pass coverage denominator did not test set membership, so its displayable-coverage figure is not comparable. Adding `All.json` improved row resolution by 7,581; 279 more labels remain ambiguous because exact identity collisions are preserved.
- M2 records a bounded match with the current DE table for Apollodorus, Caloris, Tolstoj and all Axi A2 refinements. It does not claim complete mirror parity because DE says its table can be incomplete and lag updates.
- M2 writes a 6,276,637-byte gzip route asset to `public/data/`, 569,240-byte exact-relic and 500,171-byte source indexes, and a dataset-wide audit JSON with coverage for 76 catalog categories and explicit no-route classifications. Full routes load on demand. A first static JSON import made `tsc -b` exceed Node's 4 GB heap; replacing it with compressed lazy loading restored the build.
- The privacy-safe local AlecaFrame route replay produced 20,260 items, 1,326 recipes and 61,172 local-only routes; 19,332 labels were ambiguous and 18,918 unmatched. Integrity checks had no blocking issues; the ignored output was not added to the worktree.
- M2 focused route, source-mirror, AlecaFrame, Relic identity and profile regressions pass at 37 tests / 7 files, including same-name enemy variants, row-level rotations, source priority, price gating/currency costs, exact `All.json` aliases, vendor annotation and maintainer-source behavior. The remaining 68 route probability conflicts are preserved as unknown; 23 explicit retired routes and 42,723 unknown-availability routes are distinguished.
- Latest route artifacts regenerate deterministically: gzip route SHA-256 `C2A557729D6B862C69B9428748CB01EF5797FE4B77319FC4109383DC33F2BDC2`, relic index `94FFD3D2AE7A1F32AD4CAF1E5C86CB31A317109A0E41E48613D53922C10E4043`, source index `60E016E47C1B44055FDA3736E298FF9EF2CC908BDB27C5B32809EBD8A28E26AF`, and dataset audit `802B46003AF0B9BDB79A8EB6F0010B2011F13CA297360002179361C524717A50`.
- Current validation passes: 37 focused tests / 7 files; `npm run build` (1,004 Vite modules; 11.43s Vite phase; existing large-chunk warning); `validate:sources`; 25 generated JSON snapshot checks; and `audit:prerequisites` (163 entries, 16,812 sources, no unresolved references/cycles). The new route indexes/audit have no committed comparison baseline; the checker validates their structure.
- The Rhino exact component/blueprint graph and all three relic blueprint rewards now match exact catalog IDs. The shared allocation resolver remains M3 work.
- M3 adds `sharedRequirementEngine.ts` and a public-catalog adapter over the normalized WFCD `All.json` recipe snapshot, exact graph blueprint edges, authorized Wiki nested-blueprint supplements and the normalized route/source indexes. It allocates exact inventory once across active goals and intermediates; models acquired-versus-crafted preferences, recipe alternatives, reusable/consumed/unknown blueprint consumption, batch yields, pending quantities, credits, sparse inventory flags, prerequisite states, cycles and work limits; and emits per-goal traces. The tiny exhaustive recipe-choice oracle matches the engine.
- M3 integration now uses the same global plan in Requirements/Farming, Goals, Inventory active-goal reservation tags, item detail/Crafting Trees and exact-ID Relic goal scoring. Syndicate rank-up requirements remain visible beside goal demands. Crafting detail uses exact source states and shows unrecorded inventory separately. Inventory reverse weapon-use rows use canonical recipe inputs, preserve alternative quantity ranges, and identify active-goal demand; Aklex's two Lex inputs are aggregated to two.
- M3 focused validation passes: 89 tests / 10 files with the bounded worker command recorded in `FARMING_PLANNER_VALIDATION.md`; `npx tsc -b --pretty false` passes; `npm run build` passes (1,007 Vite modules, 22.32s Vite phase, 410.78 kB optimizer Worker). Build emits a 2,079.48 kB / 144.65 kB gzip `sharedRequirementCatalog` chunk; runtime/phone timing remains unmeasured. The existing Vite large-chunk warning remains.
- Pending Foundry jobs remain an engine input and are tested separately from stock; no reliable Foundry-job field exists in the current store/profile import, so runtime recommendations do not claim to know them. Full test suite, browser journeys, responsive modes and M0 bounded retry remain for M5.

## Privacy and source-rights boundary

The original archive and personal save stay local. This branch may contain ingestion code, aggregate diagnostics, and the public routes explicitly authorized by the user. Do not commit the archive, decrypted inventory, per-record archive paths, personal quantities/ranks/fingerprints, or an AlecaFrame-derived runtime dataset; its redistribution permission remains unestablished. Public catalog generation must continue to work without AlecaFrame.

The user explicitly confirmed permission to publish routes derived from Overframe, Public Export Plus, and Wiki supplements after the route generator's initial auto-review block. Keep per-source provenance and scope that confirmation to these derived acquisition routes; it does not change the AlecaFrame local-only boundary.

## Context recovery

Read this file first, inspect git status and the latest commit, then resume the exact task above. Supporting detail lives in the other four `FARMING_PLANNER` documents; do not repeat completed baseline measurements without new evidence. Milestone 0 remains blocked until the full test suite produces a bounded complete report. The current worktree has not yet checkpointed M1–M3 code; make a coherent local milestone commit before adding M4 changes.
