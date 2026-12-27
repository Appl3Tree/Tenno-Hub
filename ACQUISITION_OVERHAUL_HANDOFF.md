# Tenno-Hub acquisition overhaul handoff

> **Historical Checkpoint (`DOC-002` / `DOC-005`):** This file preserves the Oraxia / draft PR `#483` campaign checkpoint and census denominator (`24,555` identities) as historical provenance. It is **no longer an active session resume queue**. Active obligations, verified holds (including `ControlModuleResourceBlueprint`, `GalliumResourceBlueprint`, `MorphicsResourceBlueprint`, and `src/dev/tracker/shards/decisions.json` quarantined holds), and current release receipts are tracked in [`docs/master-audit/ledger.json`](./docs/master-audit/ledger.json) and [`docs/master-audit/DOCS_RECONCILIATION.md`](./docs/master-audit/DOCS_RECONCILIATION.md).

## Goal to paste into a new session

Complete the comprehensive Tenno-Hub acquisition data and UX overhaul specified in `TENNO_HUB_ACQUISITION_OVERHAUL_CODEX_GOAL.md`. Continue the existing branch and research ledger from the Oraxia checkpoint. Audit every canonical identity and every documented acquisition alternative, correct inaccurate data and semantic duplicates, preserve distinct opportunities, resolve all unknown acquisition dispositions, and make the shared application presentation and recommendation rules consistent. Preserve the released Farming Planner, approved data rights and local-only personal imports. Finish milestones M0–M5 and every original acceptance gate, with deterministic regeneration, independent full-corpus review, regression and browser validation, and a review-ready PR. Do not merge or deploy without my explicit approval.

## Prompt to give the next session

Copy the following into the new session, along with the goal above if the session has a separate goal field.

> Continue the existing Tenno-Hub acquisition overhaul. Read `TENNO_HUB_ACQUISITION_OVERHAUL_CODEX_GOAL.md` in full, `TENNO_HUB_ACQUISITION_OVERHAUL_INITIAL_PROMPT.md`, `ACQUISITION_OVERHAUL_WORK_STATUS.md` and this handoff. The original goal is authoritative. Read applicable AGENTS.md, DATA_WORKFLOW.md, the architecture/audit/validation records and the current Farming Planner documentation as directed by the goal.
>
> Verify the actual repository, worktree, branch, remote main and GitHub PR state before editing. Resume the existing isolated worktree and preserve all validated commits and research records. Do not restart baseline validation or unrelated Build Planner optimization work. The original checkout contains unrelated changes and must remain untouched.
>
> Resume with Koumei's Saya's Visions acquisition, then Sirius & Orion, Temple and Uriel. Continue the remaining source-family and exact-ID queues across the entire catalog, including already-supported items with missing alternative methods. Use official drop tables for exact published chances and official patch notes/Wiki for costs, access and mechanics. Record evidence, conflicts, route fingerprints and exact next actions. Implement durable source corrections and tests, regenerate artifacts, and commit each validated batch.
>
> Derive every progress report from the ledger. Include total identities, fully verified, remaining unverified/unknown dispositions, missing documented probabilities, detected semantic duplicates and limits of that detector, corrections, completion percentage, current batch and exact next task. Zero unknown acquisition dispositions for legitimate items is mandatory. Do not turn an unresearched item into retired, internal or trade-only. Keep final acceptance open until every original gate is satisfied.
>
> Preserve the optimizer queue and its exact results. Use bounded paired execution only when needed for the final regression gate, with new diagnostic evidence before repeating a reproduced failure. Keep failures and timeouts open. Continue independent acquisition work while a regression gate is blocked. Update the persistent Markdown and machine-readable records before context compaction or interruption.
>
> Publish validated batches to the existing feature branch and update the draft PR. Do not merge into main, deploy, force-push, or overwrite unrelated work without my explicit approval. Once all gates pass, prepare the PR for review with final census, validation evidence and rollback plan.

## Repository and checkpoint

- Repository `Appl3Tree/Tenno-Hub`
- Worktree `C:\Users\forrest\.codex\worktrees\acquisition-data-overhaul\Tenno-Hub`
- Branch `codex/acquisition-data-overhaul-current-main`
- Last validated implementation commit `7415c48905816253fdb94f0bd0cef87a6828e407`
- Original implementation baseline `c76cedf4dfbcbff49242c74205b7eb015e7dcf62`
- At handoff, fetched origin/main was `2850a7eca3ea04ced40d1fea974c2bd1d2d3e2b9`. The branch was 9 commits behind main before the handoff documentation commits. Recheck the remote before integration.
- Main advanced with an automated data refresh, account API and profile import changes, a Pages build heap change, Star Chart spoiler protection and profile and cloud refresh changes. Reconcile them on the feature branch with care, regenerate and revalidate impacted artifacts, and retain all prior research. Do not assume a clean merge.
- The branch is published on GitHub and documented in draft PR #483 (https://github.com/Appl3Tree/Tenno-Hub/pull/483). GitHub reported it as not mergeable at creation. Reconcile latest main on the feature branch and revalidate before requesting review. No merge or deployment is authorized.

## Current ledger and acceptance

The authoritative generated census is `scripts/data/acquisition-overhaul/progress-metrics.v1.json`. Recompute after changes with `npx tsx scripts/reportAcquisitionProgress.ts --check` or without --check to regenerate. The ledger counts the union of canonical catalog identities, route rewards, inputs, item costs, relic inputs and recipe dependencies. Categories overlap. A displayable inventory count is not the denominator.

| Measure | Oraxia checkpoint |
| --- | ---: |
| Total identities | 24,555 |
| Fully verified dispositions | 1,251 |
| Verified acquisitions | 330 |
| Verified non-item dispositions | 921 |
| Unverified acquisition dispositions | 23,304 |
| No recorded method or recipe, excluding verified non-items | 12,959 |
| Ledger completion | 5.095% |
| Routes / recipes | 52,895 / 1,889 |
| Unknown-chance routes | 3,471 |
| Explicitly unpublished chances | 185 |
| Documented probability leads / conflicting leads | 1 / 1 |
| Exact-key duplicate groups | 0 |
| Unresolved same-context groups | 0 |
| Quantity-distinct context groups | 39 |
| Unrecorded-quantity routes | 12,643 |
| Unknown-availability routes | 22,061 |
| Source reviews verified / queued | 14 / 840 |
| Warframe blueprints certified | 62 / 66 |
| Route changes including migrations | 53,307 |

The 53,307 baseline differences comprise 14,503 added, 8,196 removed and 30,608 changed route IDs. They include enrichment and migrations and are not a count of independently verified acquisitions. The exact-key detector cannot prove cross-source semantic uniqueness. The remaining unverified dispositions are not all proven unobtainable. Unknown chance and unknown acquisition are separate measures. The one documented probability lead concerns conflicting Deimos Juggernaut evidence.

The metric file includes categoryProgress, sourceFamilyProgress and acceptanceMeasurements. All universe, completeness, fields, consistency and delivery gates remain open. Durability and practical quality are partial. No zero-unknown or full-corpus acceptance claim is justified.

## Resume order

1. Inspect `git status --short --branch`, `git worktree list`, `git log -5 --oneline` and the current GitHub branch/PR. Fetch origin with normal authorization when needed. Review `git log --oneline HEAD..origin/main`. Do not reset or force-push.
2. Read the status and the exact relevant records in `scripts/data/acquisition-overhaul/`. Avoid dumping the large JSON or gzip ledgers into context. Filter by exact ID using Python or TypeScript.
3. Start with Koumei's main blueprint and components. Inspect `warframe-blueprint-review-queue.v1.json` for current exact source IDs. Check Saya's Visions mission context, reward slots, prerequisites, any alternate current methods and historical methods. Then investigate Sirius & Orion, Temple and Uriel. The remaining names at this checkpoint are Koumei Blueprint, Sirius & Orion Blueprint, Temple Blueprint and Uriel Blueprint.
4. Resume the full source-family queue in `candidate-source-gaps.v1.jsonl.gz` and item research queue in `candidate-research-queue.v1.jsonl.gz`. Inspect source statuses and exact IDs, prioritizing high transitive impact and player-facing families. Continue to every identity, including supported items, internal and derived records. Use `candidate-items.v1.jsonl.gz`, `research-reviews.v1.json`, `item-certifications.v1.json`, `candidate-non-item-dispositions.v1.json` and the associated crosswalks for evidence.
5. Investigate unconfirmed and conflicting methods, especially the three blocked ControlModuleResourceBlueprint, GalliumResourceBlueprint and MorphicsResourceBlueprint identities. Preserve the specific evidence blocker and pursue independent work. Official absence alone does not prove retirement.
6. Finish cross-source semantic reconciliation, all documented fields, shared availability and UI consumer checks, independent full-corpus validation, browser/performance acceptance and review-ready PR. Do not mark the goal complete early.

## Research and implementation rules

- Use https://www.warframe.com/droptables for exact published probabilities, https://wiki.warframe.com/ for item/source mechanics and prices, and official patch notes or announcements for changes, access and event status. Check exact context, roll trigger, quantity, difficulty and patch. Prefer primary evidence by field. Record links, revision or snapshot hashes, concise rationale and conflicting evidence.
- Preserve genuinely distinct rotations, variants, quantities, reward triggers, refinements, difficulties and conditional rolls. Collapse projections of the same opportunity across source feeds using an explicit crosswalk with original fingerprints and reasons. Do not treat different quantity bundles as duplicates.
- Implement corrections in versioned generator modules or curated inputs. Never rely on hand-edited generated files. Guard source identity and fingerprints so upstream changes require review. See `scripts/lib/oraxiaBlueprints.ts`, `scripts/lib/nokkoBlueprints.ts`, `scripts/lib/narinBlueprints.ts` and their recorder and test files for recent patterns.
- Use structured source-family evidence to verify in batches where it fully enumerates facts. A single valid method does not certify an item. Check alternate methods, exact identity, all applicable fields and recipes. Bulk processing must preserve item-to-evidence linkage and stale-data detection.
- Explicitly distinguish deterministic, conditional, not applicable, not published and unknown fields. Never invent 100%, zero cost, free access or an identity. Retired, expired, out-of-rotation and inaccessible sources are informational and never actionable recommendations, even with progression ignored. Owned vaulted relic opening remains supported. Player trade is only a note when verified as the sole remaining means, never a ranked route.
- Preserve the approved global AlecaFrame contribution and permission scope. Keep personal imports local. Never commit raw private archives, account IDs, personal quantities or private logs.
- Keep Inventory, item details, Crafting Trees, Goals, Requirements/Farming Planner, Relic Planner, source details and navigation consistent through the shared model. Preserve saved profiles, allocation and import behavior. Verify responsive desktop/mobile and light/dark workflows in a browser before final acceptance.

## Generation and validation

Work in the isolated worktree. Windows PowerShell commands below are examples. Check script help and existing package scripts before using them.

~~~powershell
npx tsx scripts/generate/generateNormalizedAcquisitionRoutes.ts
npx tsx scripts/buildWarframeBlueprintReviewQueue.ts
npx tsx scripts/buildAcquisitionSemanticReview.ts
npx tsx scripts/auditAcquisitionOverhaul.ts --candidate
npx tsx scripts/reportAcquisitionProgress.ts
npx tsx scripts/auditPrerequisites.ts
npx tsx scripts/buildAcquisitionSemanticReview.ts --check
npx tsx scripts/reportAcquisitionProgress.ts --check
npx tsc -b --pretty false
~~~

Generate the source catalog first when adding a source with `npx tsx scripts/generate/generateSourceCatalog.ts`. For a researched item batch, run its recorder only after regenerating routes, then regenerate the queues and audit. Recorders that read HEAD assume the previous committed snapshot, so inspect them before rerunning after a commit. Run focused Vitest and ESLint for changed files, relevant availability and obtainability audits, source/snapshot checks, production build and `git -c core.whitespace=cr-at-eol diff --check`. Record actual outcomes and limitations. Generated JSON may be normalized to CRLF by Git on Windows.

The last Oraxia batch passed the candidate audit, two focused tests, TypeScript, scoped ESLint, prerequisite audit, semantic check, progress check and diff check. No full regression or fresh browser performance run was performed for this batch. Earlier non-optimizer regression passed 1,709 tests across 237 files in 20 shards. Browser evidence and limitations are in `scripts/data/acquisition-overhaul/browser-performance.v1.json` and the validation document. Do not treat older tests as final candidate acceptance.

## Optimizer regression queue

Preserve `scripts/data/acquisition-overhaul/optimizer-work-queue.v1.json` and the associated partial reports. The queue has 58 entries. Original shards 34 and 40 reproduced a timeout and an assertion failure respectively on clean baseline. Shards 41 and 51 have recorded individual comparison work in progress, with three paired passes for 41 and none for 51. These are persisted historical states, not evidence of a currently running process. The 54 unrun shards are 64–117. Read the exact patterns and paired results in the queue.

The recorded bounded retry command is in `ACQUISITION_OVERHAUL_VALIDATION.md`. It uses `scripts/runFarmingRegressionShards.mjs`, `--retry-report`, `--compare-workdir`, `--jobs 2`, `--timeout-ms 600000`, `--test-timeout-ms 480000` and `--resume-report`. Use a verified clean baseline worktree and a new output report. Inspect existing processes and report states first. Compare new failures individually on candidate and baseline. Do not repeatedly run inconclusive tests without new diagnostic evidence, modify optimizer assertions, or assume baseline failures waive acceptance. Final regression acceptance remains open.

## Persistent records and delivery

- `ACQUISITION_OVERHAUL_WORK_STATUS.md` is the current concise checkpoint and exact next task.
- `ACQUISITION_OVERHAUL_DATA_AUDIT.md` records census, definitions and source reconciliation.
- `ACQUISITION_OVERHAUL_ARCHITECTURE.md` describes source priority, normalized schema, access, UI and refresh decisions.
- `ACQUISITION_OVERHAUL_VALIDATION.md` records exact test outcomes, browser evidence and limitations.
- `ACQUISITION_OVERHAUL_WORK_HISTORY.md` preserves prior checkpoints.
- `scripts/data/acquisition-overhaul/` contains the machine-readable queues, reviews, certifications, migrations, crosswalks, metrics and regression records.
- Update these records with each meaningful batch. Keep the exact next ID or source, blockers and commands. Commit regularly and push the feature branch. Keep the draft PR honest about incomplete gates.
- Before final delivery, regenerate from clean approved inputs, independently audit the whole corpus and source families, run all applicable tests and validators, review actual UI flows and performance, and document rollback. Include final metrics and open evidence limitations in the PR. Ask for explicit release approval. Never merge or deploy without it.

## Moving to another computer

The acquisition worktree is clean and its tracked files are published on the feature branch in PR #483. All acquisition research ledgers, generated snapshots, source inputs and handoff documents are tracked. No ignored files were found under external, scripts/data or public/data in that worktree. Node dependencies and local build outputs are recreated on the new computer.

~~~powershell
git clone --branch codex/acquisition-data-overhaul-current-main https://github.com/Appl3Tree/Tenno-Hub.git Tenno-Hub
Set-Location Tenno-Hub
npm ci
git status --short --branch
npx tsx scripts/buildAcquisitionSemanticReview.ts --check
npx tsx scripts/reportAcquisitionProgress.ts --check
~~~

Use the new checkout path on the new computer. No access to the old Windows worktree path is required. Read the continuation prompt above. Fetch main and inspect PR #483 before integrating upstream changes.

The original account-integration checkout is separate. It had 208 modified and 748 untracked files. Of the untracked files, 634 are already tracked in the acquisition branch and 114 are absent there. These additional files belong mostly to separate account and syndicate work. They have not been merged into this acquisition branch.

A local, unvalidated account snapshot branch named codex/account-api-workspace-handoff was prepared without modifying the original checkout. It excludes private profiling and account synchronization metadata. Publication of that separate snapshot was rejected by automatic approval review because the remaining workspace content may contain sensitive information and the destination was not verified for it. It is not available from GitHub. Review the separate workspace and its data permissions before transferring it. Keep private files in an approved secure channel.
