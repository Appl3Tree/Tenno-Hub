# Account integration acceptance matrix

## Upstream reconciliation and review corrections

Operational Supply uses event-specific exported boundaries, including rank 1 with 1,000 standing through migration and pack restoration. All registered standing models have boundary coverage. The AlecaFrame review treats explicit zero as an existing quantity and shares its application decisions with reconciliation. Tests cover keep-local, merge, overwrite, per-item choices and provenance.

Combined-source acquisition regeneration retains all main reward/source pairs and material route semantics. The prospecting identity regression is covered by a route-generation test. See [work status](../ACCOUNT_API_INTEGRATION_WORK_STATUS.md) for current validation.

## PR #475 correctness review

| Area | Published behavior | Corrected behavior | Evidence |
| --- | --- | --- | --- |
| Account isolation | Merging synthetic B into A changed the identity to B while retaining A's augment. | Reject conflicting identities before mutation. Full replacement starts from defaults, including for Drive restoration. Legacy identity-less backups remain restorable. | `accountReviewReconciliation.test.ts`, cloud codec and scoped storage tests |
| Standing | Changing rank 5 with 100,000 standing to rank 1 retained 100,000 and could fund a 50,000 purchase. | Rank 1 has unknown standing until a valid balance is supplied. The previous balance is historical and cannot fund a purchase. | Shared standing reconciliation, acquisition and browser checks |
| Inventory | Profile counts remained at their first imported value, including after explicit zero. | Profile-owned counts follow 0 → 1 → 3 → 0. Reviewed and manual counts, including zero, take precedence. Unknown legacy quantities remain untouched. | Synthetic profile, ownership, rank distribution and pack round-trip tests |

The account CI workflow runs synthetic account, syndicate, storage, cloud and AlecaFrame reconciliation tests, disposition and vendor audits, and TypeScript. It omits optimizer tests. Local validation passed 124 focused tests and 1,438 non-optimizer tests, TypeScript, the production build and both coverage audits. Repository lint added zero diagnostics against the published commit. The rank-only legacy fixture was adjusted to reflect its actual number of copies.

### Final upstream validation

The clean forced TypeScript check and production build passed. All 130 account tests and 1,445 non-optimizer tests passed. Farming data and focused checks passed, and regenerated data matches the committed artifacts. Full lint has zero new diagnostics against the prior published commit. Acquisition comparison found zero lost reward/source pairs or changed material route semantics.

## Release preview follow-up

The focused AlecaFrame file-chooser attempt succeeded using a synthetic encrypted fixture. Shared vendor quantities, ranked mods and Arcanes, blueprint inventory, reload persistence and the planner's locked vendor routes were observed. See [browser acceptance](account-browser-acceptance.md).

## Final current-main assessment

Account integration is ready for the documented supported scope. Candidate tests passed 1,424/1,424 across 128 files, TypeScript and production build passed, and no lint diagnostics were added against current main. All 368 dispositions and 2,423 eligible ownership mappings remain intact. The [work status](../ACCOUNT_API_INTEGRATION_WORK_STATUS.md) records the exact comparison points, remaining data limitations and rendered acceptance scope. Build Planner performance is assessed independently.

This matrix tracks the original 27 requirements. Status describes functional coverage. A schema disposition alone does not count as an integrated feature. Rendered evidence is recorded in [browser acceptance](account-browser-acceptance.md). No additional personal evidence is required.

## Current-main candidate review · 2026-12-18

The [candidate manifest](account-release-candidate-manifest.md) identifies the account overlay on current main. The original 368-path and 2,458-offering dispositions remain in scope. The supplied response resolves 20/20 affiliations. Vendor ownership resolves 2,423/2,423 eligible offerings. The 35 exceptions are 27 bundles, four services, three permanent unlocks and one wallet reward. Unknown rank restrictions remain conservative for 76 Tau offerings.

The candidate’s rendered synthetic import exposed a Tau visibility gap. Explicitly reported Tau affiliations now show without marking the Tau quest complete. Both Tau cards, the vendor modal and unknown restrictions were observed in the in-app browser after rebuilding. A file chooser stalled, so the broader [prior browser checklist](account-browser-acceptance.md) is historical evidence. Cross-feature, persistence and mocked authenticated switching tests cover the candidate independently. The independent [performance plan](../BUILD_PLANNER_PERFORMANCE_OVERHAUL.md) records inherited optimizer failures.

## Historical acceptance position

The account integration and ownership checks pass. The release decision remains subject to the optimizer failures described in [diagnostics](account-optimizer-diagnostics.md). The [functional path review](account-api-functional-coverage.md) distinguishes 114 integrated, 30 metadata-only, 119 excluded and 105 structural paths. Conditional consumers count as integrated. The [vendor audit](syndicate-ownership-audit.md) resolves 2,423/2,423 eligible offerings. The [rank report](syndicate-rank-gate-groups.md) records 76 unknown Tau gates and the sources investigated. Virmink is resolved to rank 1.

The in-app browser rendered the static probe, development server and production preview after moving the servers to host-local IPv4 loopback. The [rendered checks](account-browser-acceptance.md) cover imports, shared ownership, removal, persistence, Arcane ranks, planners and restoration. The non-optimizer suite passed 1,170 tests across 76 files. The [optimizer diagnostics](account-optimizer-diagnostics.md) record 299/311 passes across post-correction runs and 12 original time-limit failures. Repository lint reports 835 errors and 13 warnings versus 885 and 19 on the clean base. No added diagnostic messages remain in the comparison. See [release issues](account-release-issues.md) for the consolidated limitations. No release was authorized.

| Requirement | Status | Source and automated evidence | Browser | Remaining limits and external evidence | Blocks release |
| --- | --- | --- | --- | --- | --- |
| 1 Repository and workflow | Implemented and validated | Branch and working-tree inspection, work status | N/A | Preserve unrelated changes, no publication authorized | No |
| 2 Supplied references | Implemented and validated | `scripts/auditSyndicateIntegration.ts`, local profile audit | Prior import | Personal files remain local | No |
| 3 Field accountability | Implemented and validated | `docs/account-api-coverage.md`, `scripts/generateAccountCoverage.mjs` | N/A | 368 dispositions include partial and excluded fields | No |
| 4 Existing deficiencies | Implemented and validated | Reconciliation and vendor audits, `docs/account-data-reconciliation.md` | Prior | Audit coverage does not imply feature completion | No |
| 5 Shared architecture | Partially implemented | `src/domain/account/profileObservations.ts`, `src/store/progressPack.ts`, `accountIntegration.test.ts`, `progressPack.test.ts` | Prior import and restore | Import times retained, capture ordering and full conflict history remain open | Yes |
| 6 Affiliations | Implemented but not fully validated | `src/domain/syndicates/accountRegistry.ts`, `profileImport.test.ts`, `accountIntegration.test.ts` | Prior, 28 supplied tags | Future unknown tags retained, no Tau tags in supplied snapshot | Yes |
| 7 Tau syndicates | Partially implemented | `src/domain/catalog/syndicates/vendorEntries/tau.ts`, `wikiResearch.test.ts` | Prior UI | 73 Helamek and three Catulast gates lack published item-level restrictions. Unknown access remains conservative | No |
| 8 Standing | Implemented but not fully validated | `src/domain/account/profileObservations.ts`, `standingBoundaries.test.ts`, `docs/account-final-evidence.md` | Automated boundary checks | Export-coordinate conversion uses independent adapter evidence. Tau uses separately sourced Wiki boundaries. Inconsistent coordinates remain unknown | No |
| 9 Daily allowances and Focus | Partially implemented | `src/domain/account/dailyAllowances.ts`, `src/components/account/DailyAllowanceSummary.tsx`, `accountIntegration.test.ts` | Prior dashboard | Remaining versus earned and special caps need comparison, no inferred reset completion | Yes |
| 10 Nightwave | Partially implemented | `src/domain/account/profileObservations.ts`, `accountIntegration.test.ts` | Prior active season | Versioned prestige caps and seasonal challenge rules incomplete | Yes |
| 11 Vendor ownership | Implemented and validated | `src/domain/syndicates/offeringOwnership.ts`, `offeringOwnership.test.ts`, `src/components/syndicates/SyndicateDetailsModal.tsx` | Import, edit, shared vendors and restore | 2,423 of 2,423 inventory-eligible offerings resolve | No |
| 12 AlecaFrame | Implemented and validated | `src/utils/alecaFrameImport.ts`, `alecaFrameReconcile.ts`, `alecaFrameProgression.ts`, corresponding tests | Synthetic encrypted import and reconciliation | File lacks account ID and reliable capture time. Unmatched identities remain unresolved | No |
| 13 Mastery | Partially implemented | `src/domain/catalog/masteryEquipment.ts`, `src/domain/logic/__tests__/masteryEngine.test.ts`, `profileImport.test.ts` | Prior mastery | Rank-40 and unrecognized equipment need evidence | Yes |
| 14 Star Chart | Partially implemented | `src/utils/profileImport.ts`, `src/pages/starChart/starChartAccess.ts`, `starChartAccess.test.ts` | Prior chart | Explicit mission tiers and unknown tags need verified encoding | Yes |
| 15 Challenges and achievements | Partially implemented | `src/domain/account/challengeIdentity.ts`, `accountIntegration.test.ts` | Not fully checked | Unknown IDs and seasonal semantics remain | Yes |
| 16 Intrinsics and Focus | Partially implemented | `src/domain/account/profileObservations.ts`, `profileImport.test.ts`, `src/pages/AccountProfile.tsx` | Prior Intrinsics | Point-pool spendability and unsupported keys remain unknown | Yes |
| 17 Identity and clan | Partially implemented | `src/utils/profileImport.ts`, `src/domain/account/profileObservations.ts`, `accountIntegration.test.ts` | Prior profile | Platform, alliance and encounter metadata coverage incomplete | Yes |
| 18 Equipment and customization | Partially implemented | `src/domain/account/equippedObservations.ts`, `accountIntegration.test.ts`, `src/pages/AccountProfile.tsx` | New preset display not independently verified | Unique four-slot join only, configs and other slots lack verified reconciliation | Yes |
| 19 Statistics and Codex | Partially implemented | `src/domain/account/statisticIdentities.ts`, `codexRequirements.ts`, `statisticIdentities.test.ts`, `wikiResearch.test.ts` | Prior statistics | Unresolved paths retained, provisional names never establish completion | Yes |
| 20 Source authority | Partially implemented | `docs/account-data-reconciliation.md`, `src/domain/account/profileObservations.ts`, `accountIntegration.test.ts`, `alecaFrameReconcile.test.ts` | Prior import preview | Full conflict history and reliable capture ordering unavailable | Yes |
| 21 Downstream consumers | Partially implemented | `src/domain/syndicates/vendorAcquisition.ts`, `src/domain/logic/requirementEngine.ts`, `vendorAcquisition.test.ts`, `sourcePrerequisiteAccess.test.ts` | Prior Farming Planner and Handbook | Remaining cross-feature scenarios below | Yes |
| 22 User experience | Implemented but not fully validated | `src/pages/AccountProfile.tsx`, `src/components/AlecaFrameImport.tsx`, `src/pages/Imports.tsx` | Prior desktop and narrow viewport | New provenance and preset display need rendered review | Yes |
| 23 Data pipeline | Partially implemented | `scripts/generate/generateSyndicateOfferingIdentities.ts`, `generateSyndicateExportItems.mjs`, `generateCodexScanIdentities.ts`, `generateSyndicateExportEvidence.ts` | N/A | Source-linked identities and Tau boundary data are integrated. Unpublished vendor gates remain unknown | No |
| 24 Automated checks | Partially implemented | [Baseline comparison](account-regression-baseline.md), [optimizer diagnostics](account-optimizer-diagnostics.md), [lint by file and rule](account-lint-baseline.md) | N/A | Optimizer rechecks have failures and incomplete cases. Repository-wide lint and upstream data validation still fail | Yes |
| 25 Real-account acceptance | Implemented but not fully validated | Local profile, synthetic AlecaFrame fixture and [browser scenarios](account-browser-acceptance.md) | Current build, import, edits, restore and narrow layout | Additional edge combinations are covered by automated tests. No new personal evidence is required | No |
| 26 Deliverables | Implemented but not fully validated | Source, catalogs, adapters, migrations, docs and tests | Prior | Final acceptance report remains provisional | Yes |
| 27 Definition of done | Partially implemented | All rows above | Partial | Open release-blocking rows remain | Yes |

## Functional data-flow review

The paths in the field audit describe validation and persistence. This table records the consumer and remaining limits for the meaningful groups.

| Data | Consumer and state | Status and evidence |
| --- | --- | --- |
| Identity, platform, clan and alliance | Profile and identity guard | Partial. Account ID guard and reported alliance membership tested. Alliance name, permissions and platform details remain unverified. |
| Mastery rank, XP and completion | Mastery and dashboard shared state | Partial. Known thresholds tested. Rank-40 ambiguity remains. Ownership is independent. |
| Preset, configuration and lenses | Profile reported equipment and Build Planner | Partial. Unique slot joins and lens paths retained. Known weapon slot polarities can be applied explicitly. Complete configurations are not applied to builds. |
| Focus, Intrinsics and pools | Profile, Intrinsics and reset estimates | Partial. Known ranks and raw pools retained. Spendability and school selection require further verification. |
| Affiliations and standing | Syndicates, requirements and purchase evaluation | Export and Wiki rank coordinates are converted within valid boundaries. Simaris uses its rankless capacity. Raw values and provenance are preserved; inconsistent inputs remain unknown. |
| Daily allowances | Dashboard and Daily Reset Tracker | Partial. Progress estimates use reported remaining values, no automatic completion. Weekly tracker uses separate supported reset evidence. |
| Nightwave | Active season display and rewards | Partial. Exact active tag is required. Historical records remain isolated. |
| Challenges and achievements | Challenge progress and achievements | Partial. Known IDs and thresholds only. Unknown and seasonal records need evidence. |
| Missions, Steel Path and Tau | Star Chart and prerequisite derivation | Partial. Known normal and explicit verified mode evidence applied. Unknown tier semantics retained. |
| Quest evidence | Handbook and prerequisites | Partial. Shared prerequisite state shown. Unverified quest evidence is not inferred from unrelated statistics. |
| Codex scans | Profile statistics and scan requirements | Partial. Exact paths or explicit exported aliases only establish completion. |
| Enemy, equipment, ability, mission, race and PvP statistics | Paginated Profile statistics | Partial. Raw counters retained, exact identity coverage varies. |
| Lifetime statistics | Profile totals | Partial. Supported numeric values displayed. Unknown fields have explicit audit dispositions. |
| Death marks and encounters | Account Profile and Progress Pack | Reported marks and flags are retained as metadata without inferring completion. |

## Cross-feature acceptance

| Feature | Source and automated coverage | Browser and release status |
| --- | --- | --- |
| Dashboard, Daily Reset | `DailyAllowanceSummary.tsx`, `dailyAllowances.ts`, `accountIntegration.test.ts` | Prior dashboard verified, estimates require live cap evidence. Blocked for exact allowance semantics. |
| Weekly Reset | `WarframeResetTracker.tsx`, existing reset tests | Partial. No real-account weekly completion inference verified. |
| Inventory, Syndicates, vendor modal | `offeringOwnership.ts`, `offeringOwnership.test.ts`, `alecaFrameReconcile.test.ts` | Prior real-account ownership, shared vendors, ranks, edit and reload verified. All 2,423 eligible offerings now resolve. |
| Mastery and Star Chart | `masteryEngine.test.ts`, `starChartAccess.test.ts`, `profileImport.test.ts` | Prior chart and mastery checked. Mode and rank-40 gaps remain. |
| Handbook and prerequisites | `src/pages/Handbook.tsx`, `syndicatePrereqs.ts`, `sourcePrerequisiteAccess.test.ts` | Prior shared quest and rank display checked. More real imported unlock cases needed. |
| Goals and Farming Planner | `catalogGoals.ts`, `catalogGoals.test.ts`, `vendorAcquisition.ts`, `vendorAcquisition.test.ts` | Prior eligible purchase checked. Rank-locked and insufficient-funds rendering and Arcane target-copy scenarios need browser acceptance. |
| Relic and Build Planner | `src/pages/Relics.tsx`, `src/pages/tools/ModBuilder.tsx`, `relicCatalog.test.ts` | Shared inventory inputs inspected. Account-specific browser scenarios remain open. |
| Achievements, Codex and global search | `challengeIdentity.ts`, `codexRequirements.ts`, `statisticIdentities.test.ts` | Exact identities only. Real-account cross-feature navigation and unknown-state checks remain open. |
| Progress Pack | `src/store/progressPack.ts`, `progressPack.test.ts`, `accountIntegration.test.ts` | Prior export, restore and reload verified. Preserve unknown observations and rank distributions. |

The release remains on hold for unresolved optimizer validation. Rendered acceptance covers the scenarios recorded above and in the browser report. See the work status for current tests and the release issues report for independently actionable limitations. No additional personal evidence is required.
