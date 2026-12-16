# Farming Planner overhaul work status

## Release approval — December 16, 2026

The user explicitly approved release through PR #473 and the narrow regression
exception documented below. It covers only the recorded baseline-matched
assertions and inconclusive timeouts. New failures, changed signatures, material
performance regressions and Farming Planner regressions remain release blockers.
The 22 paired process timeouts and 16 explicit test timeouts remain inconclusive.

The candidate at `56db7eae` passed [PR validation](https://github.com/Appl3Tree/Tenno-Hub/actions/runs/49866441979)
and [push validation](https://github.com/Appl3Tree/Tenno-Hub/actions/runs/49866420659).
The branch included `main` at `4dfb572a` when approval was recorded. Check the
new commit's required checks and current base again before merging.

### Separate follow-up work

- **Acquisition coverage** — investigate unsupported paths by player impact.
  Unknown evidence and owned-vaulted paths remain explicitly distinguished.
- **Catalog performance** — reduce duplicated large catalog representations and
  measure cold main-thread stalls and long-session memory retention.
- **Build Planner regression debt** — investigate the exact inherited assertion
  signatures and inconclusive timeouts separately. The exception does not waive
  new failures or material slowdowns.

After merge, verify the Pages deployment and smoke-test the production workflows.

## Production acceptance — December 16

The in-app production preview accepted a personal inventory file through the
actual file selector. The review and merge preserved local-only records and
unrelated progress. Optional explicit quest and syndicate progression was
applied. Inventory and goal state survived reload. Temporary test goals were
removed and the original accessibility and spoiler preferences restored.

Preview testing exposed two defects. Goal trees now use the same globally
allocated requirements as the planners, and Relic Planner shows owned vaulted
relics by default while filtering to outstanding targets. The production build
and focused tests passed at implementation checkpoint `8f3d3ff0`. Current
`main` was integrated at `2ee67150`, including the World State and Tau changes.
Final validation and the PR checks are recorded with the candidate commit.

**Release blockers** Any new regression or failed final check remains blocking.
The user has approved the exception and authorized delivery.

**Next task** Verify the release checks, merge PR #473 and validate the deployed
workflows. No personal snapshot is committed.

## Previous candidate review — historical, December 16

Branch `codex/farming-planner-overhaul`, draft
[PR #473](https://github.com/Appl3Tree/Tenno-Hub/pull/473). Implementation
checkpoint `3b618dd7` regenerated identically from the committed data. Keep unmerged and
undeployed until explicit approval. The current audit and validation sections
record the final candidate evidence; earlier checkpoints below are historical.

The feature branch incorporates current `main` and retains both ES worker
output and the benchmark entry points. A Vite conflict had prevented PR runs;
after resolving it, a branch push trigger also made validation explicit.
The combined production build, 99 farming data tests, 13 focused tests,
production data validation and recommendation checks passed locally. At
`eb209105`, [PR validation](https://github.com/Appl3Tree/Tenno-Hub/actions/runs/49848020898)
and [push validation](https://github.com/Appl3Tree/Tenno-Hub/actions/runs/49847992644)
both passed. The documentation checkpoint requires its own final PR check.

The maintainer managed production contribution remains the only global
AlecaFrame integration. Resource family corrections and explicit personal
quest/rank import improve planning without inferring progression. The local
snapshot replay and populated preview are documented in validation and
benchmark. Review the generated audit for remaining exact ID blockers.

**Release blockers:** current PR validation must pass on the final commit;
the browser file selection workflow still needs a successful manual check.
No deployment or merge has been authorized.

**Limitations requiring review:** unknown acquisition and prerequisite evidence
remains visible as unknown. Owned vaulted relic paths are conditional.
The browser still loads large catalog chunks and can block the main thread.
The proposed regression exception below remains unapproved: only the recorded
baseline matched assertions and inconclusive paired timeouts qualify. New
failures, changed signatures, material slowdowns and Farming Planner failures
remain blockers.

**Proposed limitations:** 553 candidates require owned vaulted relics; 1,198
have unknown paths. The candidate denominator includes uncertain eligibility.
Unknown progression can be recorded manually where the importer lacks explicit
facts. These limits can hide useful routes or leave access unverified.

**Follow-up:** reduce duplicated catalog loading and investigate the measured
main-thread stalls. The 24-cycle run showed repeated heap collection, but
does not prove that long sessions cannot leak. See the benchmark for timings.

**Delivery and rollback:** after explicit approval, merge through the normal
review and validation process. A push to main triggers `deploy.yml`; inspect
the Pages deployment and smoke check Inventory, Goals, Farming and Relic
Planner. If the release fails, revert the release commit or merge on main
through a reviewed revert PR, preserving the prior approved contribution and
its generated datasets together. The normal Pages workflow rebuilds the
previous behavior. Do not force push or regenerate without the approved input.

**Next task:** review the final PR checks and the browser import limitation,
then request the user's decision on the narrowly scoped exception and delivery.

## Previous candidate — historical

## Current functional release candidate — December 16

Branch `codex/farming-planner-overhaul`, draft
[PR #473](https://github.com/Appl3Tree/Tenno-Hub/pull/473). Starting checkpoint
`f9dd4062`. Keep draft, unmerged and undeployed until the user reviews the
functional acceptance report and explicitly approves delivery.

1. Recursive support is 3,252 / 5,215 candidates, with 553 additional
   owned-vaulted-relic paths. This is a candidate rate, with uncertain
   eligibility remaining. See the audit for category totals and blockers.
2. Grandmother exchanges, Kuva, fish processing and Shrine Defense have
   evidence-backed paths. All 70 standalone non-Prime Warframes have supported
   paths. Helminth and Orion are internal/inherent. Excalibur Prime is
   unavailable. The 33 vaulted Prime paths remain conditional on ownership.
3. The default planner retains unverified sources separately. Local replay
   cannot verify progression. Synthetic tests and browser review cover access
   distinctions and shared goal targets.
4. Five production navigation cycles completed in the browser. Cold blocking
   and large chunks remain limitations. Memory stability for long populated
   sessions is unproven.
5. Focused data, production, source, build, determinism and changed-module
   lint checks pass locally. The 22 paired optimizer timeouts remain
   inconclusive. The proposed exception below remains unapproved.
6. Clean checkout generation uses the approved contribution. A read-only
   pull-request workflow was added because existing workflows did not run
   on this branch. The clean Linux validation check passed at `d3eca67e`.
7. Remaining acquisition gaps and unknown gates are documented in the audit.
   The next task is to review populated navigation memory,
   and investigate high-impact blockers when new evidence exists. Review the
   proposed exception and player-facing limitations before release approval.

## Approved exception scope

Only the following baseline-matched assertions are covered by the exception.
Exact messages are recorded in the linked reports.

Optimizer assertions
- build optimizer scoring drops a rank-zero Cedo mod when its removal improves finite Expected TTK
- build optimizer scoring keeps a better elemental/base-damage replacement slot in full-pool finite-TTK refinement
- build optimizer scoring keeps a finite-TTK elemental and fire-rate pair with an alternate outgoing slot choice
- build optimizer scoring keeps slot alternatives across outgoing effect families in melee Expected TTK refinement
- build optimizer scoring keeps the exact best Laetum full-pool finite-TTK score
- build optimizer scoring retains a long-duration multi-element DoT package in mixed-defense Expected TTK
- build optimizer scoring retains cross-class Expected TTK scores when Galvanized cadence affects shortlist ranking
- fixed-window DPS objective runs the exact fixed-window closeout after mixed-pool proxy convergence

Damage assertions
- Eximus Advantage Wiki effect parses all ranks and applies only to sustained headshots against an Eximus target
- Combat Reload active-buff snapshot parses every rank and leaves pellet-trigger probability inactive in Realistic
- Range Advantage Wiki modeling parses all six Wiki ranks for Akjagara variants
- Range Advantage Wiki modeling activates only beyond 10m and applies the additive bonus in Initial state

The 22 paired process timeouts and 16 explicit test timeouts remain inconclusive.
Their exact cases are recorded in `scripts/data/farmingRegression-production-optimizer-extended.v1.json`.
No new failure, changed signature, material slowdown or Farming Planner regression is covered.

Implementation checkpoint `427201c0` and checksum correction `d3eca67e`.
The first two GitHub checks failed during regeneration. The second identified
source checksums that differed with Git line endings. Source text hashes now
normalize CRLF to LF. Node 22.16.0 is pinned in the workflows.
[Run 49777665431](https://github.com/Appl3Tree/Tenno-Hub/actions/runs/49777665431) passed
clean checkout regeneration, data and planner validation, and the production
build on Linux without an installed AlecaFrame application.

## Previous checkpoint — December 16 (historical)

Branch `codex/farming-planner-overhaul`, draft
[PR #473](https://github.com/Appl3Tree/Tenno-Hub/pull/473). Starting checkpoint
`83eeacb7`. Validated implementation checkpoint `0d3dd62e`. The approved
maintainer-managed production architecture and personal inventory boundary
remain unchanged.

1. Recursive support is 3,181 / 5,217 candidates (60.97%). Another 553 depend
   on owned vaulted relics. Unknown eligibility prevents a definitive percentage
   of all legitimate items.
2. Common resources now include Lanthorn, Quill and Tumor routes. Remaining
   high-impact blockers include Grandmother Token and several remaining resources.
   There are 47 unclassified blueprints and one other blueprint.
3. Of 72 non-Prime Warframes, 68 have supported paths. Of 53 Prime Warframes,
   19 have supported paths, 33 require vaulted relic ownership and one is
   explicitly unavailable. Progression and timing still apply.
4. Production validation and local inventory replay pass. Five synthetic
   scenario groups check partial crafting, shared relics and resources, and
   Requirements agreement. Local progression was unknown, so the account replay
   did not establish accessible recommendations.
5. Farming and Relic Planner navigation were checked in the in-app browser.
   Unknown source access stays unverified and evidence loads on demand.
6. Desktop and phone-size preview measurements are recorded in the benchmark.
   Large chunks, cold blocking and navigation heap reclamation remain open.
7. The 22 paired optimizer timeouts remain inconclusive. Matching baseline
   assertion failures and four baseline-matched damage failures remain separate.
   The proposed exception covers only documented inherited cases and needs
   user approval. It does not waive farming regressions.
8. Clean checkouts use the approved generated contribution without AlecaFrame.
   Source, integrity, production build and the 86-test farming shard pass.
9. Recommendation quality is demonstrated for synthetic unlocked goals.
   Account-specific access still depends on the user's tracked progression.
10. Release acceptance remains open for user review of these limitations.
    Keep the PR draft, unmerged and undeployed. The next task is review of the
    exception and remaining player-facing limitations, followed by targeted
    verification of the highest-impact unresolved dependencies.

The non-Prime audit still flags Brysko's component blueprints and Excalibur
Umbra's projection inputs. Helminth and Orion & Sirius also need identity or
recipe review. The next source task is to verify Grandmother Token acquisition
and its exchange costs for the ten affected catalog records. The availability
audit reports 27,818 unknown and 18,363 partially known prerequisite records.
These require source-specific evidence before promotion.

## Proposed release exception — approval required

Consider accepting the documented baseline-matched assertion failures and the
22 paired optimizer timeouts only after reviewing the linked paired reports in
the validation history. The timeouts are inconclusive on both revisions and
provide no evidence of a pass. The exception would cover only those named cases
and the four matching damage failures. It would exclude new failures, changed
failure signatures, materially worse timing and all Farming Planner regressions.
Keep the PR in draft until the user approves the scope and functional limitations.

## Earlier production checkpoint — December 16

- Branch `codex/farming-planner-overhaul`, draft [PR #473](https://github.com/Appl3Tree/Tenno-Hub/pull/473); starting checkpoint `87778893`, validated implementations `3b493aaa` and `6d032e9b`.
- Maintainer-managed AlecaFrame production integration remains the architecture.
  Personal inventory stays local. No archive or personal save is committed.
- Production: 2,958 / 5,998 direct IDs, 1,280 unresolved, 42,326 routes,
  1,829 recipes and 50 unclassified blueprints. Eighty ability override records
  were classified from their exact ability results and lack of inventory use.
  See the audit for comparable
  counts, evidence and remaining root causes. The three targeted blueprint and
  four recipe-input gaps were resolved before this checkpoint.
- Source gates are inherited conservatively. Unverified sources can be shown
  separately without being ranked as accessible. See validation for real-account
  and cross-feature evidence and limitations.
- M1/M3 have implementation and focused checks; M2 remains open for unresolved
  source evidence, M4 for incomplete access and availability evidence, M5 for
  remaining functional and release acceptance. M0 retains 22 paired optimizer
  timeouts as inconclusive and matching baseline failures as separate debt.
- The new source suggestions were checked in the production browser. Desktop
  and phone-size workflow measurements are in the benchmark; memory release
  and physical phone performance remain unverified.
- Next task: review remaining blueprint identity groups and source-specific
  availability using evidence, and trace memory after navigation. Keep the PR in draft; no merge or
  deployment until acceptance and the user's review of release limitations.

## Earlier production checkpoint (historical)

- Branch `codex/farming-planner-overhaul`, draft [PR #473](https://github.com/Appl3Tree/Tenno-Hub/pull/473).
- The browser game-data import and IndexedDB overlay were removed. Personal
  inventory import remains local.
- The approved build input feeds the production catalog, recipes, routes,
  relic tables, source access and reverse dependencies. CI preserves the
  checked-in input without an installed AlecaFrame archive.
- The maintainer confirmed written permission for derived global data.
  Archive and personal files remain excluded.
- M0 remains open for 22 paired optimizer process timeouts. The 96-shard run
  passed 48, had 13 baseline-matched failing groups and 35 timeouts on both
  revisions. Extended individual retries and diagnostic reruns matched across
  revisions, including eight assertion messages. M1 and M3 have production
  integration and focused cross-feature checks. M2 remains open with 1,445
  unresolved IDs and 12,926 unclassified candidate routes. M4 remains open
  because many availability and prerequisite states lack evidence. M5 remains
  open while the remaining process timeouts and existing assertion failures
  remain unresolved.
- Current browser benchmarks and real-account validation are recorded in the
  benchmark and validation docs.
- Exact Clan research fields resolved 137 displayable IDs. The remaining 678
  legacy-hint gaps need exact source evidence. Verify route-specific
  progression evidence and investigate the remaining gaps. Keep the pull
  request in draft.
- The corrected relic-location reconciliation excludes 12,225 refined or
  invalid location rows and removes 7,668 invalid published routes. Production
  now has 41,851 routes after resolving 431 exact named vendor candidates and
  four same-name syndicate blueprint identities.
  Forced refresh and archive-free generation are checked against the generated
  output hashes.
- Exact StoreItems blueprint path correspondence adds six routes for two
  inventory identities. One additional official flat-table reward has an
  unambiguous source context.
- Next task is to profile the 22 paired optimizer process timeouts in isolation,
  then investigate the 678 legacy-hint gaps with exact source evidence and the
  remaining unknown progression gates.

| Milestone | Current status | Remaining acceptance work |
| --- | --- | --- |
| M0 | Partial | Paired individual retries isolate 22 process timeouts; eight assertion messages match the base. |
| M1 | Partial | Unified production integration passes focused checks; unresolved upstream identities remain. |
| M2 | Partial | Resolve or classify 1,445 acquisition gaps and 12,926 unclassified candidate routes. |
| M3 | Partial | Shared allocation passes account scenarios; persisted Foundry-job evidence remains unavailable. |
| M4 | Partial | Verify additional route-specific availability and prerequisites. |
| M5 | Partial | Review the matched baseline failures and 22 inconclusive optimizer cases before release. |

## Historical checkpoints

The previous checkpoint below describes the superseded local import design.

Updated: 2026-12-14

## Current checkpoint

- Branch: `codex/farming-planner-overhaul`; six implementation/milestone commits plus the final acceptance commit are based on `origin/main` at `e6dff85c`.
- Draft pull request: [#473](https://github.com/Appl3Tree/Tenno-Hub/pull/473) is open; it has not been merged or deployed.
- Working directory: isolated Codex worktree. The original checkout has extensive pre-existing changes and was left untouched.
- Current milestone: **M0, M1, M2, M4 and M5 remain open; M3 implemented with focused validation**.
- Next exact task: validate the real archive through the browser file chooser and reload, then investigate remaining optimizer timeouts and unresolved acquisition records using the reports. Keep PR #473 in draft; do not merge or deploy.
- Implementation checkpoint: `166f3614` on base `e6dff85c`, pushed to the draft branch. The original checkout remains untouched. The evidence checkpoint follows this commit.

## Milestones

| Milestone | Status | Evidence / next step |
| --- | --- | --- |
| 0. Reproduce failures and establish baseline | Partial | Seven file shards and 96 optimizer shards were attempted. Four damage failures and three isolated optimizer failures have matching base error messages. Three longer paired retries completed: two failed by name on both revisions and one passed on both. Other timed-out shards remain inconclusive. |
| 1. Canonical items, recipes and inventory migration | Partial | Local archive import, IndexedDB persistence, replacement, removal, diagnostics and runtime overlays are implemented. Local validator passes; real file selection in the browser remains unverified. |
| 2. Acquisition ingestion and reconciliation | Partial | Official reconciliation spans 44,169 rows, corrects 1,927 routes and adds 59 exact mission routes. The public report has 2,676 direct, 582 craftable only, 36 inherent, 49 internal, 12 unavailable and 2,643 unresolved of 5,998. Local enrichment has 2,684 direct IDs through exact mission matching. |
| 3. Shared inventory-aware requirements engine | Implemented | Requirements/Farming, Goals, Inventory, item trees and Relic Planner use the shared allocator. Local validation covers seven scenarios; pending jobs still lack a trustworthy persisted feed. |
| 4. Farming Planner and progression UX | Partial | Source availability, explicit vault status, live Varzia and prerequisite checks are integrated. Event and rotation windows without evidence remain unknown; broader availability coverage is open. |
| 5. Acceptance, regression and delivery | Partial | Production build and lint comparison pass. Browser measurements and synthetic decoding pass. Optimizer timeouts and real browser file selection remain open. Draft PR stays unmerged and undeployed. |

## Baseline evidence

- The supplied audit and goal documents were read in full before implementation.
- The original M0 baseline ran at `fd9ed145`. The feature branch is now rebased onto `origin/main` at `e6dff85c` (`e6dff85cee677fa33dfbfac6fd1a67cd09856cce`).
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
- Current route generation passes with 42,746 exact-ID routes. The latest compressed asset is 6,276,683 bytes; 42,246/55,840 reward rows resolve, 510 duplicate rows are removed, and 68 same-priority probability disagreements remain unknown. Route artifacts regenerate deterministically; current hashes are recorded in `FARMING_PLANNER_VALIDATION.md`.
- The Rhino exact component/blueprint graph and all three relic blueprint rewards now match exact catalog IDs. The shared allocation resolver remains M3 work.
- M3 adds `sharedRequirementEngine.ts` and a public-catalog adapter over the normalized WFCD `All.json` recipe snapshot, exact graph blueprint edges, authorized Wiki nested-blueprint supplements and the normalized route/source indexes. It allocates exact inventory once across active goals and intermediates; models acquired-versus-crafted preferences, recipe alternatives, reusable/consumed/unknown blueprint consumption, batch yields, pending quantities, credits, sparse inventory flags, prerequisite states, cycles and work limits; and emits per-goal traces. The tiny exhaustive recipe-choice oracle matches the engine.
- M3 integration now uses the same global plan in Requirements/Farming, Goals, Inventory active-goal reservation tags, item detail/Crafting Trees and exact-ID Relic goal scoring. Syndicate rank-up requirements remain visible beside goal demands. Crafting detail uses exact source states and shows unrecorded inventory separately. Inventory reverse weapon-use rows use canonical recipe inputs, preserve alternative quantity ranges, and identify active-goal demand; Aklex's two Lex inputs are aggregated to two.
- M3 focused validation passes: 89 tests / 10 files with the bounded worker command recorded in `FARMING_PLANNER_VALIDATION.md`; `npx tsc -b --pretty false` passes; `npm run build` passes (1,007 Vite modules, 22.32s Vite phase, 410.78 kB optimizer Worker). Build emits a 2,079.48 kB / 144.65 kB gzip `sharedRequirementCatalog` chunk; runtime/phone timing remains unmeasured. The existing Vite large-chunk warning remains.
- Pending Foundry jobs remain an engine input and are tested separately from stock; no reliable Foundry-job field exists in the current store/profile import, so runtime recommendations do not claim to know them.
- M4 is implemented and browser-reviewed. The isolated preview journey added a synthetic Rhino Prime goal, verified the 17-item shared plan, expanded route evidence, checked exact Rhino Prime Blueprint/Chassis/Neuroptics/Systems rewards and a relic run, confirmed preference persistence after reload, and removed test goal/relic data. No inventory counts were changed.
- M4 preferences default to `prioritize-accessible` with spoiler protection on. In the isolated browser, both changes persisted across reload and were restored to defaults. The latest 2026-12-14 preview build transformed 1,012 modules in a 9.33s Vite phase; existing large-chunk warnings remain (`sharedRequirementCatalog` 2,080.46 kB / 144.98 kB gzip; source catalog 7,152.18 kB / 919.19 kB gzip; full catalog 13,754.54 kB / 1,162.54 kB gzip).
- The benchmark script measures compressed/decoded route size, gzip/JSON parse time, Node heap/RSS deltas, deterministic results and 1/5/10/20/25-goal recompute timings. It has no pre-overhaul baseline and no browser Worker or mobile-memory result; no improvement claim is made.
- A versioned maintainer override pipeline now validates item/alias/recipe/source/prerequisite/route add/remove/replace operations, exact scopes, rationale/evidence, expected pre-change hashes for remove/replace and stale-source diagnostics. The configured override set is empty. Regeneration fails on stale overrides; see `DATA_WORKFLOW.md`.
- The user explicitly confirmed permission to publish derived routes from Overframe, Public Export Plus and Wiki supplements. AlecaFrame archive data, personal-save records and AlecaFrame-derived runtime data remain local-only.
- Cross-milestone validation passes at 164 tests / 22 files; the isolated override tests pass at 5 tests / 2 files. `npm run build` passes at 1,012 modules (Vite 9.33s). `validate:sources`, `validate:data-snapshot` (28 JSON files), and `audit:prerequisites` (163 entries / 16,812 sources, no unresolved references or cycles) pass on the current base. `validate:external-data` retains the known 13 upstream `NaN` chances and one relic row missing `relicName`.
- The full suite is inconclusive, not a pass: a deterministic shard exposed the `quest_tau` fixture mismatch; an earlier shard hit the `worldStateCache.test.ts` “older snapshot” order failure; the optimizer-heavy shard was interrupted after more than three minutes without a summary. The initial unsorted and 20-minute runs were also inconclusive. See exact commands and limits in `FARMING_PLANNER_VALIDATION.md`.

## Privacy and source-rights boundary

The original archive and personal save stay local. This branch may contain ingestion code, aggregate diagnostics, and the public routes explicitly authorized by the user. Do not commit the archive, decrypted inventory, per-record archive paths, personal quantities/ranks/fingerprints, or an AlecaFrame-derived runtime dataset; its redistribution permission remains unestablished. Public catalog generation must continue to work without AlecaFrame.

The user explicitly confirmed permission to publish routes derived from Overframe, Public Export Plus, and Wiki supplements after the route generator's initial auto-review block. Keep per-source provenance and scope that confirmation to these derived acquisition routes; it does not change the AlecaFrame local-only boundary.

## Context recovery

Read this file first, inspect git status and the latest commit, then resume the exact task above. Supporting detail lives in the other four `FARMING_PLANNER` documents; do not repeat completed baseline measurements without new evidence. Milestone 0 remains blocked until the full suite produces a bounded complete report. The current worktree is rebased, its focused checks pass, and draft PR #473 is open. Do not merge or deploy.
