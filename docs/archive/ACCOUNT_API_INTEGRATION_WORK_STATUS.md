# Account API integration work status

## PR #475 upstream reconciliation · 2026-12-18

Integrated main `dae48c722f5d16e776e9ce163cf1d7c8f6576c10` into release `5156a6c2`. Preserved the original workspace. Regenerated acquisition data from the combined sources and corrected prospecting blueprint routing to use the reviewed identity and reusable recipe. Comparison with main found zero lost reward IDs or reward/source pairs and zero material route differences; 145 new IDs were added and 100 Nightwave IDs changed display labels.

Operational Supply previously rejected rank 1 with 1,000 standing and discarded it on restore. It now uses the exported event boundaries, accepts and restores that balance, and limits the UI to rank 3. The standing-model audit covers every registered rank. The official event thresholds are documented in [Hotfix 22.3.4](https://www.warframe.com/uk/patch-notes/pc/22-3-4) and the checked-in syndicate export.

An explicit local zero previously appeared as a new AlecaFrame record, inflating the keep-local preview. Preview and reconciliation now share the same decisions for all modes and individual choices. The synthetic browser check retained zero after importing and reported two other changes. Optional progression is described in the confirmation.

The in-app preview verified standing after reload and the synthetic encrypted import. Full release checks and GitHub validation are recorded below as they complete.

## PR #475 correctness review

The published `f3c804af` reproduced three failures with synthetic tests. The follow-up rejects cross-account merges and internally conflicting identities, restores Drive backups through full replacement, and preserves legacy identity-less backups through explicit replacement. A pristine state may accept an identified merge. Existing populated identity-less state cannot be safely merged with an identified pack.

Rank-only changes now invalidate spendable standing and retain the previous balance as history. Valid simultaneous balances, including zero, remain supported. Purchase evaluation and the grid use the same rank boundaries. Invalid or blank input cannot establish standing.

Inventory quantities now retain per-item authority for profile, reviewed AlecaFrame and manual edits. Repeated profile imports update profile-owned rows including zero. Missing or invalid counts and legacy quantities are preserved. Rank distributions and provenance survive packs, migration and cloud serialization.

The [acceptance matrix](docs/account-api-acceptance.md) and [browser record](docs/account-browser-acceptance.md) describe the review checks. The dedicated account CI workflow uses synthetic tests and excludes optimizer execution. Final local validation passed 124 focused tests across 19 files and 1,438 non-optimizer tests across 129 files. TypeScript and production build passed. The audits retained 368 dispositions and 2,423 eligible mappings, with 35 exceptions and 76 unknown rank gates. Repository lint remains at 809 errors and 14 warnings, with zero new diagnostics against the published commit. A synthetic legacy rank fixture was corrected to contain enough copies for its recorded ranks. GitHub checks are tracked on PR #475.

### Final validation

- 130/130 account tests across 20 files and 1,445/1,445 non-optimizer tests across 130 files passed. The initial run identified a stale registry-count assertion, updated for the new 23rd entry, with the full suite rerun afterward.
- Clean forced TypeScript and production build passed. The local default 4 GB heap exhausted memory, so both CI workflows now allow 6 GB. A clean forced check passed at that limit.
- Farming generation, generated-data verification, 99 farming-data tests, 14 focused farming tests, source validation, availability, obtainability, production and recommendation checks passed. Two generated audit totals were refreshed after regeneration.
- Repository lint remained at 809 errors and 14 warnings, with zero additions or removals compared with the previously published commit. The existing lint debt is unchanged.
- Account audit: 368 dispositions (114 integrated, 30 metadata, 119 excluded, 105 structural). Vendor audit: 2,423 automatic of 2,423 eligible, 2,188 unique canonical identities, 35 documented exceptions and 76 unknown rank gates. Unknown gates remain conservative.
- Main has 46,596 acquisition routes and the candidate has 46,641. The 100 replaced Nightwave route IDs retain the same reward/source and material semantics. No reward/source pairs were lost.
- In-app preview verified the event standing after reload and a synthetic keep-local import preserving a manual zero. No live account data was used. GitHub checks and mergeability are tracked on PR #475.

## Release candidate review

**Account integration is ready for the documented supported scope. Build Planner performance remains on hold as a separate workstream.** The release candidate is based on main at `c76cedf4dfbcbff49242c74205b7eb015e7dcf62`. Main already contains correlated histories from `6e2f9634`.

The [candidate manifest](docs/account-release-candidate-manifest.md) lists the reviewed changes. The historical merge base was `c7d80574715104bc2e62924e1caff46857488493`. The original workspace and unrelated Build Planner work remain preserved. A sparse-state account identity guard was corrected during release review and is covered by a synthetic regression test.

The published candidate includes regenerated farming acquisition artifacts and a recommendation-validator compatibility fix found during GitHub validation. The full farming workflow is being rechecked against the committed tree.

### Validation and scope

- 1,425 non-optimizer tests passed across 128 files, compared with 1,342 across 116 files on main. TypeScript, production build and scoped account lint passed. Repository lint had 809 errors and 14 warnings versus 852 and 20 on main. No new diagnostics were found.
- All 368 API paths have dispositions. The breakdown is 114 integrated, 30 metadata-only, 119 excluded and 105 structural. The supplied local profile resolved 20/20 affiliations and 281/298 missions. Unknown identities are handled conservatively.
- All 2,423 eligible offerings resolve to inventory identities. The other 35 are 27 bundles, four services, three permanent unlocks and one wallet reward. The 76 undocumented rank gates remain unknown.
- The in-app browser rendered desktop and mobile previews and verified synthetic import, reload, Tau visibility and shared augment ownership and removal. The release preview also imported a synthetic encrypted AlecaFrame file, showed the blueprint and ranked mod and Arcane copies, preserved them after reload, and displayed the same augment in both vendors. The Farming Planner showed one remaining copy with both rank-locked vendor routes. Automated authenticated switching passed. Live cloud switching was not exercised. See [browser acceptance](docs/account-browser-acceptance.md).
- The five-mod timeout and Tenet numerical mismatch reproduce on main. Braton and Cedo production Burst benchmarks returned identical legal builds and scores. The bounded Expected TTK attempts were inconclusive on both trees. See the [independent performance workstream](BUILD_PLANNER_PERFORMANCE_OVERHAUL.md).

## Historical checkpoints

## Final acceptance checkpoint · 2026-12-17

Branch `codex/account-api-integration` at `c4a9e5d107b4063b48a385cd3883fa802b2ae5c5` plus the preserved working tree. Clean merge base `c7d80574715104bc2e62924e1caff46857488493`. Existing Build Planner, Farming Planner and Tau changes remain intact. No merge, push or deployment was performed.

**Release recommendation · HOLD.** Account integration and vendor ownership are ready for their verified supported scope. Build Planner still fails 12 original time limits. Repository-wide lint retains inherited errors. Rendered acceptance passed the recorded scenarios, with the limits in the browser report. No further personal evidence or user action is required.

### Validation

- Complete non-optimizer suite passed 1,170 tests in 76 files. The earlier 1,138 count covered only `src`; 29 script tests, the common-event regression and two synthetic storage-scope tests account for the current total. The historical 1,143/74 dot-only run has no recoverable name-level snapshot. See [test reconciliation](docs/account-validation-reconciliation.md).
- The full optimizer run before corrections completed 311 cases, with 296 passes and 15 failures. After corrections, the original 14 produced two passes and 12 timeouts with unchanged limits. All synchronous assertions in the timeout cases returned before Vitest's elapsed-time check. The other 295 passed after three isolated rechecks, and two earlier extra cases passed separately. This gives 299/311 passing cases and 12 timeouts across the post-correction runs. The [individual results](docs/account-optimizer-final-results.md) record names, configurations, baseline and current runtimes.
- The five-mod slowdown first appeared in the historical correlated-status change `6e2f9634`. The one-mod mixed-defense case took 536.501 seconds versus 4.792 on the clean base. Exact status histories are retained. See [diagnostics](docs/account-optimizer-diagnostics.md) for profiling and the numerical corrections. The original timeouts and search quality were preserved.
- TypeScript and production build passed. The one-run Build Planner benchmark returned 44/44 legal builds. Scoped lint passed. Full lint has 835 errors and 13 warnings versus 885 and 19 on the clean base. Message-level comparison found zero added and 56 removed diagnostics.
- Account schema, functional and vendor identity audits passed. All 368 paths are accounted for with 114 integrated, 30 metadata-only, 119 excluded and 105 structural. All 2,423 eligible offerings resolve automatically, with 2,188 canonical identities. The other 35 are 27 bundles, four services, three permanent unlocks and one wallet reward.
- The 76 unknown Tau rank gates comprise 73 Helamek offerings and three Catulast bundles. Unknown access remains unknown, while ownership remains visible. The supplied response has no Tau balances. See [source findings](docs/account-final-evidence.md) and [grouped gates](docs/syndicate-rank-gate-groups.md).
- The in-app browser rendered the production and development previews on host-local IPv4. [Browser acceptance](docs/account-browser-acceptance.md) records imports, shared ownership, removal, reload, restoration, standing, planner access and desktop/mobile observations. Synthetic tests additionally cover local profile isolation. Authenticated cloud switching was not exercised in the browser.
- Strict upstream checks retain 13 NaN drop chances and one unnamed relic from the source feed. No values were fabricated.

### Remaining work and resume commands

1. Investigate exact-history optimizer performance without reducing damage accuracy or search quality. The original five-mod test takes 47.296 seconds against a five-second limit. The 12 timed cases and baseline limitations are listed in the individual report.
2. Resolve undocumented vendor restrictions if authoritative public manifests become available. Access is conservatively unknown in the meantime.
3. Revalidate optimizer cases after any performance correction with `node scripts/runAccountOptimizerAcceptance.mjs`. It checkpoints by source fingerprint and retains failures. For the other cases use `node scripts/runAccountOptimizerRemainder.mjs <shard> 3` with shard 0, 1 and 2. These runners use the existing local historical inventory and write to `.tmp/account-optimizer-*`.
4. Re-run `npx vitest run --exclude src/domain/logic/__tests__/buildOptimizer.test.ts --maxWorkers=4`, `npx tsc -b`, `npm run build` and lint comparisons after subsequent changes. Preserve the original test limits.

The sections below are historical checkpoints and may contain superseded counts or browser limitations.

## Continuation checkpoint · 2026-12-16

Branch `codex/account-api-integration`, base HEAD `c4a9e5d107b4063b48a385cd3883fa802b2ae5c5`.
The working tree contains independent Build Planner, Farming Planner and Tau changes. Preserve them.
No merge or deployment has been performed.

**Release recommendation · HOLD.** The remaining optimizer results and rendered acceptance are inconclusive.
The undocumented vendor gates remain conservative. No personal screenshots, transactions or additional account snapshots are required.
See [release issues](docs/account-release-issues.md), [acceptance matrix](docs/account-api-acceptance.md) and [source findings](docs/account-final-evidence.md).

## Completed integration

- All 368 observed paths have structural dispositions. The independent [functional review](docs/account-api-functional-coverage.md) distinguishes consumers, retained metadata, exclusions and containers.
- Centralized inventory owns vendor collection state. The [ownership audit](docs/syndicate-ownership-audit.md) resolves 2,423 of 2,423 eligible offerings, 2,188 unique canonical items, and 2,423 of 2,458 total offerings. The other 35 comprise 27 bundles, four services, three permanent unlocks and one wallet reward. Repeatable inventory items retain quantity tracking.
- The Quills Mote Amp Blueprint joins the exported store identity to its exact recipe and crafted output. The AlecaFrame Recipes regression preserves the blueprint and crafted item separately.
- Rank-coordinate conversion uses exported intervals, including Conclave. Separate Wiki rank tables supply the two Tau ladders. Simaris uses its documented rankless capacity. Invalid coordinates remain unknown and raw values and provenance are retained. Kahl and Nightcap are non-standing systems.
- The 76 unknown gates are 73 Helamek offerings and three Catulast Aya bundles. The [grouped report](docs/syndicate-rank-gate-groups.md) records prices and sources. No item-level rank was published in the reviewed sources. Unknown gates do not imply access. Virmink's conflicting export rank zero is resolved to Wiki rank one.
- Reported clan, platform and encounter metadata now survives partial imports and Progress Packs. Exact equipped weapon polarity values can be applied to the Build Planner's eight main slots through an explicit action. Unsupported or conflicting polarity values are rejected.
- A local profile restore exposed optional inventory maps being added during a full Progress Pack restore. Full restore now preserves sparse inventory and rank quantities. A regression test covers the behavior.
- Existing account reconciliation preserves AlecaFrame inventory, shares acquisition and requirement evaluation across views, and keeps historical Nightwave separate from the active season.

## Validation

- See [acceptance](docs/account-api-acceptance.md) for feature and browser evidence, [optimizer diagnostics](docs/account-optimizer-diagnostics.md) and [case details](docs/account-optimizer-case-details.md) for bounded results.
- TypeScript and production build passed after the persistence correction. All 1,138 non-optimizer tests passed across 68 files. The [baseline comparison](docs/account-regression-baseline.md) records the optimizer limits. Source validation and prerequisite audit passed. Strict external validation reports 13 upstream NaN drop chances and one unnamed relic.
- Regenerating syndicate metadata produced identical SHA-256 hashes. The full lint message comparison found zero added and 56 removed diagnostics. Scoped lint on the final persistence change reports seven inherited errors in `progressPack.ts`.
- Repository lint reports 835 errors and 13 warnings versus 885 and 19 on the clean base. The [comparison](docs/account-lint-baseline.md) has no added or worsened file/rule groups. Previously added Tau, relic and Portau hook diagnostics were corrected.
- The in-app browser timed out on development and production loopback previews. HTTP and server-render checks establish availability and component rendering only. Desktop and mobile interaction remain unverified.
- Local profile replay and full Progress Pack restore and rehydration passed using isolated memory storage. Import took 1,345.52 ms including dynamic loading, restore 31.17 ms, persisted state 402,224 bytes and formatted pack 661,373 bytes. Server render times were 9.73–27.87 ms for Syndicates and 1.62–7.87 ms for Account Profile. These exclude layout and paint.
- The local profile contained 776 exact Codex scan paths and 203 unresolved paths. No unresolved path establishes completion. The [functional review](docs/account-api-functional-coverage.md) counts 114 integrated, 30 metadata-only, 119 excluded and 105 structural paths.
- Personal files remain outside version control. The local profile is usable with `scripts/auditSyndicateIntegration.ts`. Earlier local real-file import and restore checks are historical evidence.

## Remaining engineering work

1. Resolve the numerical optimizer assertion and finite-oracle cost with an independently verified comparison. The twelve incomplete cases remain inconclusive. Preserve search quality, formulas and original test expectations.
2. Resolve the 76 item-level gates when a public manifest or Wiki table supplies them. Keep unknown access conservative until then.
3. Repeat rendered acceptance when the in-app browser can reach the local server. Run desktop and mobile import, ownership, planner and Progress Pack flows.
4. Review inherited repository lint and upstream data validation failures before release. Run source, prerequisite, data and regression checks again after changes.

## Continuity

The [reconciliation rules](docs/account-data-reconciliation.md) describe source precedence. The [syndicate coverage](docs/syndicate-data-coverage.md) and [functional path audit](docs/account-api-functional-coverage.md) describe data coverage. Regenerate identities with `npm run generate:syndicate-identities`, then run the vendor reports and `node scripts/reportAccountFunctionalCoverage.mjs`. Keep raw personal data out of commits.
