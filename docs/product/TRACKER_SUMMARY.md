# Tenno-Hub Product Tracker Summary

Generated deterministically from `src/dev/tracker/shards/*.json` against baseline `f277f0b6a2c2b42d4821ab76ac6c581103292abf`.

- **Features:** 38 total (38 verified, 8 proposed additions)
- **Defects:** 0 open (0 P0, 0 P1, 12 regressions)
- **API Fields:** 30 tracked (27 integrated, 0 upgrade planned)
- **QA Expectation Cases:** 45 expected (45 passed, 0 failed, 0 uncovered)
- **Research & Decisions:** 23 primary citations, 14 architectural decisions
- **Release Gates:** 18 / 18 passing

## Canonical Route & Overlay Coverage (23 Canonical Slugs + `#search-detail`)

| Route / Surface | Features | Linked Defects | QA Cases |
|---|---|---:|---:|
| `dashboard` | `FEAT-SHELL-NAV`, `FEAT-DASHBOARD`, `FEAT-ADD-SESSION-PLAN` | 6 | 4 |
| `world-state` | `FEAT-WS-DESCENDIA`, `FEAT-WORLD-STATE`, `FEAT-ADD-NIGHTWAVE-PLANNER`, `FEAT-ADD-SP-CALENDAR` | 4 | 5 |
| `goals` | `FEAT-MEDIA-CATALOG-THUMB`, `FEAT-GOALS` | 2 | 2 |
| `mastery` | `FEAT-MASTERY` | 0 | 1 |
| `prereqs` | `FEAT-PREREQS` | 1 | 1 |
| `syndicates` | `FEAT-SYNDICATES` | 4 | 1 |
| `intrinsics` | `FEAT-INTRINSICS` | 0 | 1 |
| `challenges` | `FEAT-CHALLENGES` | 0 | 1 |
| `account-profile` | `FEAT-ACCOUNT-PROFILE` | 2 | 1 |
| `handbook` | `FEAT-HANDBOOK` | 1 | 1 |
| `codex` | `FEAT-CODEX-RELEASE-DATA`, `FEAT-CODEX-UNIFIED`, `FEAT-CODEX-INCLUSION-EXCLUSION-FILTERS` | 6 | 5 |
| `inventory` | `FEAT-INVENTORY`, `FEAT-CODEX-SPECIALIST-SYNC`, `FEAT-CATALOG-MEDIA-UI-ROLLOUT` | 3 | 3 |
| `mods` | `FEAT-MODS` | 1 | 1 |
| `arcanes` | `FEAT-ARCANES` | 0 | 1 |
| `star-chart` | `FEAT-STAR-CHART` | 4 | 1 |
| `farming` | `FEAT-FARMING` | 4 | 1 |
| `relic-planner` | `FEAT-RELIC-PLANNER` | 3 | 1 |
| `build-planner` | `FEAT-BUILD-PLANNER`, `FEAT-BUILD-SHARE` | 3 | 2 |
| `portau-solver` | `FEAT-PORTAU-SOLVER` | 1 | 1 |
| `komi-solver` | `FEAT-KOMI-SOLVER` | 1 | 1 |
| `imports` | `FEAT-IMPORTS` | 0 | 1 |
| `settings` | `FEAT-SETTINGS` | 2 | 1 |
| `diagnostics` | `FEAT-DEV-TRACKER`, `FEAT-DIAGNOSTICS` | 1 | 2 |
| `#search-detail` | `FEAT-SEARCH-DETAIL`, `FEAT-CATALOG-MEDIA-SAME-ORIGIN`, `FEAT-ACQUISITION-VERIFICATION` | 7 | 6 |

## Feature & Capability Registry (38)

| ID | Milestone | Route | Priority | Status | Verification | Defects | QA Cases | Scope |
|---|---|---|---|---|---|---:|---:|---|
| `FEAT-DEV-TRACKER` | `M0` | `diagnostics` | `P0` | `released` | `independently_verified` | 0 | 1 | core |
| `FEAT-WS-DESCENDIA` | `M1` | `world-state` | `P0` | `released` | `independently_verified` | 1 | 2 | core |
| `FEAT-MEDIA-CATALOG-THUMB` | `M1` | `goals` | `P0` | `released` | `independently_verified` | 2 | 1 | core |
| `FEAT-SHELL-NAV` | `M2` | `dashboard` | `P0` | `released` | `independently_verified` | 3 | 2 | core |
| `FEAT-SEARCH-DETAIL` | `M2` | `#search-detail` | `P0` | `released` | `independently_verified` | 1 | 1 | core |
| `FEAT-DASHBOARD` | `M3` | `dashboard` | `P1` | `released` | `independently_verified` | 2 | 1 | core |
| `FEAT-WORLD-STATE` | `M2` | `world-state` | `P0` | `released` | `independently_verified` | 3 | 1 | core |
| `FEAT-GOALS` | `M3` | `goals` | `P0` | `released` | `independently_verified` | 1 | 1 | core |
| `FEAT-MASTERY` | `M3` | `mastery` | `P1` | `released` | `independently_verified` | 0 | 1 | core |
| `FEAT-PREREQS` | `M2` | `prereqs` | `P0` | `released` | `independently_verified` | 1 | 1 | historical |
| `FEAT-SYNDICATES` | `M3` | `syndicates` | `P0` | `released` | `independently_verified` | 4 | 1 | historical |
| `FEAT-INTRINSICS` | `M3` | `intrinsics` | `P1` | `released` | `independently_verified` | 0 | 1 | core |
| `FEAT-CHALLENGES` | `M3` | `challenges` | `P2` | `released` | `independently_verified` | 0 | 1 | core |
| `FEAT-ACCOUNT-PROFILE` | `M2` | `account-profile` | `P1` | `released` | `independently_verified` | 2 | 1 | core |
| `FEAT-HANDBOOK` | `M3` | `handbook` | `P1` | `released` | `independently_verified` | 1 | 1 | historical |
| `FEAT-INVENTORY` | `M3` | `inventory` | `P1` | `released` | `independently_verified` | 1 | 1 | core |
| `FEAT-MODS` | `M3` | `mods` | `P1` | `released` | `independently_verified` | 0 | 1 | core |
| `FEAT-ARCANES` | `M3` | `arcanes` | `P1` | `released` | `independently_verified` | 0 | 1 | core |
| `FEAT-STAR-CHART` | `M2` | `star-chart` | `P0` | `released` | `independently_verified` | 4 | 1 | historical |
| `FEAT-FARMING` | `M2` | `farming` | `P0` | `released` | `independently_verified` | 3 | 1 | core |
| `FEAT-RELIC-PLANNER` | `M2` | `relic-planner` | `P0` | `released` | `independently_verified` | 2 | 1 | core |
| `FEAT-BUILD-PLANNER` | `M3` | `build-planner` | `P0` | `released` | `independently_verified` | 3 | 1 | historical |
| `FEAT-BUILD-SHARE` | `M3` | `build-planner` | `P1` | `released` | `independently_verified` | 0 | 1 | core |
| `FEAT-PORTAU-SOLVER` | `M3` | `portau-solver` | `P1` | `released` | `independently_verified` | 1 | 1 | core |
| `FEAT-KOMI-SOLVER` | `M3` | `komi-solver` | `P1` | `released` | `independently_verified` | 1 | 1 | core |
| `FEAT-IMPORTS` | `M2` | `imports` | `P0` | `released` | `independently_verified` | 0 | 1 | core |
| `FEAT-SETTINGS` | `M3` | `settings` | `P1` | `released` | `independently_verified` | 2 | 1 | core |
| `FEAT-DIAGNOSTICS` | `M2` | `diagnostics` | `P1` | `released` | `independently_verified` | 1 | 1 | historical |
| `FEAT-ADD-NIGHTWAVE-PLANNER` | `M3` | `world-state` | `P2` | `released` | `independently_verified` | 0 | 1 | proposed |
| `FEAT-ADD-SP-CALENDAR` | `M3` | `world-state` | `P1` | `released` | `independently_verified` | 0 | 1 | proposed |
| `FEAT-ADD-SESSION-PLAN` | `M3` | `dashboard` | `P2` | `released` | `independently_verified` | 0 | 1 | proposed |
| `FEAT-CODEX-RELEASE-DATA` | `M1` | `codex` | `P0` | `released` | `independently_verified` | 3 | 1 | proposed |
| `FEAT-CODEX-UNIFIED` | `M2` | `codex` | `P0` | `released` | `independently_verified` | 0 | 1 | proposed |
| `FEAT-CODEX-SPECIALIST-SYNC` | `M3` | `inventory` | `P1` | `released` | `independently_verified` | 1 | 1 | proposed |
| `FEAT-CATALOG-MEDIA-SAME-ORIGIN` | `M1` | `#search-detail` | `P0` | `verified` | `independently_verified` | 2 | 1 | proposed |
| `FEAT-CATALOG-MEDIA-UI-ROLLOUT` | `M2` | `inventory` | `P0` | `verified` | `independently_verified` | 1 | 1 | proposed |
| `FEAT-ACQUISITION-VERIFICATION` | `M2` | `#search-detail` | `P0` | `verified` | `independently_verified` | 7 | 4 | core |
| `FEAT-CODEX-INCLUSION-EXCLUSION-FILTERS` | `M3` | `codex` | `P0` | `released` | `independently_verified` | 3 | 3 | core |

## Verified Baseline Defect Ledger (56)

| ID | Sev | Milestone | Feature | Status | Regression | Primary Anchor | Title |
|---|---|---|---|---|---|---|---|
| `WS-DESC-DETAIL` | `P0` | `M1` | `FEAT-WS-DESCENDIA` | `verified` | `no` | `src/pages/WorldState.tsx:1170-1192` | The Descendia Buried in Nested Pulse-Rail Details, Capped at 3 Modifiers in 9px Text & Exposing Raw WFCD Tokens |
| `WS-TRUNC-CONCLAVE` | `P1` | `M2` | `FEAT-WORLD-STATE` | `verified` | `no` | `src/pages/WorldState.tsx:1163` | World State Conclave Section Advertises Full Challenge Count (e.g. 12) While Silently Rendering Only 4 |
| `WS-TRUNC-NEWS-SALES-BOUNTIES` | `P1` | `M2` | `FEAT-WORLD-STATE` | `verified` | `no` | `src/pages/WorldState.tsx:1020` | Silent List Truncation Across News (5), Flash Sales (6), Baro Schedule (3), Darvo Deals (1) & Bounty Pools (6) |
| `MEDIA-THUMB-RAW-UNDEFINED` | `P0` | `M1` | `FEAT-MEDIA-CATALOG-THUMB` | `verified` | `yes` | `src/pages/goals/GoalCard.tsx:76` | GoalCard and Mastery Pass Always-Undefined FULL_CATALOG raw.imageName to CatalogThumb |
| `SC-INSPECTOR-OVERFLOW` | `P0` | `M2` | `FEAT-STAR-CHART` | `verified` | `yes` | `src/pages/starChart/StarChartMap.tsx:1758-1760` | Star Chart Node Inspector Breaks Flex Scroll Clamping on Both Mobile and Desktop |
| `SC-PROXIMA-TAU-DROPMETA` | `P0` | `M2` | `FEAT-STAR-CHART` | `verified` | `yes` | `src/pages/starChart/StarChartProximaView.tsx:136-154` | Proxima and Tau Star Chart Views Omit dropMetaLookup Causing All (0) and Mission Rewards (0) Tabs |
| `SC-TAU-NODE-LABELS` | `P0` | `M2` | `FEAT-STAR-CHART` | `verified` | `no` | `src/pages/starChart/StarChartMap.tsx:1300` | StarChartMap tauVisuals Guard Suppresses All Screen-Space Node Labels on Tau Realms |
| `SC-DUVIRI-ORPHAN-ID` | `P0` | `M2` | `FEAT-STAR-CHART` | `verified` | `no` | `src/pages/starChart/StarChartDuviriView.tsx:15` | StarChartDuviriView Writes Circuit Completion to Orphaned node:duviri/circuit Key |
| `REL-OMNIA-REQUIEM` | `P0` | `M2` | `FEAT-RELIC-PLANNER` | `verified` | `no` | `src/pages/Relics.tsx:419` | Relic Planner Falsely Claims and Matches Omnia Fissures for Requiem Relics |
| `REL-VOID-TRACE-AVG` | `P0` | `M2` | `FEAT-RELIC-PLANNER` | `verified` | `no` | `src/pages/relics/VoidTraceCalc.tsx:74` | Void Trace Calculator Uses Minimum Floor (6/run) Instead of True Uniform Average (18/run) |
| `SYN-MODAL-REGRESSION` | `P0` | `M3` | `FEAT-SYNDICATES` | `verified` | `yes` | `src/components/syndicates/SyndicateDetailsModal.tsx:1-1057` | Orphaned 1,057-Line SyndicateDetailsModal Dropped Filters, Checklists, Days-to-Max & Collapsed 76 Unknown Tau Rank Gates |
| `SYN-TAU-SPOILER-LEAK` | `P0` | `M2` | `FEAT-SYNDICATES` | `verified` | `yes` | `src/components/syndicates/SyndicatesGrid.tsx:56-61` | SyndicatesGrid Leaks Tau Syndicates (Fornax Alliance & Cleaving Glaive) Into Misc When Spoiler Protection Is Enabled |
| `SYN-EASY3-MATH-COPY` | `P1` | `M3` | `FEAT-SYNDICATES` | `verified` | `no` | `src/components/syndicates/SyndicateBalanceGuide.tsx:96` | SyndicateBalanceGuide Falsely Claims Every Easy-3 Pledge Advances Two Factions Inside the Trio |
| `PRQ-SPOILER-AND-SCOPE` | `P0` | `M2` | `FEAT-PREREQS` | `verified` | `yes` | `src/pages/Prerequisites.tsx:27` | Prerequisites Page Exposes Late-Game Spoiler Quests in Plain Text and Mixes 89 Non-Quest Systems Flatly With 49 Quests |
| `ACC-KAHL-CAP-BUG` | `P1` | `M2` | `FEAT-ACCOUNT-PROFILE` | `verified` | `no` | `src/domain/account/dailyAllowances.ts:12-16` | dailyAllowances.ts Applies Fake MR Standing Cap to Kahl's Garrison While Omitting Cephalon Simaris and Conclave Caps |
| `ACC-RAW-LOTUS-NOISE` | `P1` | `M2` | `FEAT-ACCOUNT-PROFILE` | `verified` | `no` | `src/pages/AccountProfile.tsx:111-119` | Account Profile Leaks Matchmaking Bitmasks, Garbles Fallback Lotus Names, Uses Invalid role='tablist' & Flashes +0 Import Banner |
| `ACC-POLARITY-UNWIRED` | `P1` | `M2` | `FEAT-BUILD-PLANNER` | `verified` | `no` | `src/domain/account/equippedObservations.ts:23-35` | Imported Weapon slotPolarities Are Documented as Integrated for Build Planner Yet Have Zero UI or Optimizer Consumers |
| `PORTAU-KEYBOARD-TRAP` | `P0` | `M3` | `FEAT-PORTAU-SOLVER` | `verified` | `no` | `src/pages/tools/PortauSolver.tsx:177-183` | Portau Solver Blocks Keyboard Users From Playing Selected Hand Cards (Especially Jokers), Lacks Undo & Uses 7px-9px Text |
| `KOMI-DUPLICATE-MAIN` | `P1` | `M3` | `FEAT-KOMI-SOLVER` | `verified` | `no` | `src/pages/tools/KomiSolver.tsx:258` | Komi Solver Renders Nested <main> Landmark, Links to Deprecated Fandom Wiki & Uses Sub-44px 9x9 Cells on Mobile |
| `A11Y-DIALOG-FOCUS-TRAPS` | `P1` | `M2` | `FEAT-SHELL-NAV` | `verified` | `no` | `src/pages/starChart/StarChartModal.tsx:123-146` | Six Modal Overlays Lack Focus Traps, Initial Focus Placement, and Focus Restoration (IntrinsicsPanel Also Lacks role='dialog' & Escape) |
| `HB-SCROLL-AND-DRAWER` | `P1` | `M3` | `FEAT-HANDBOOK` | `verified` | `yes` | `src/pages/handbook/HandbookDocsShell.tsx:58-99` | Handbook Loses Reading Scroll Position on Tool Return, Hijacks Global Escape to Exit & Truncates Search at 24 |
| `BP-WORKER-TIMEOUT-CHURN` | `P0` | `M3` | `FEAT-BUILD-PLANNER` | `verified` | `no` | `src/workers/optimizerWorkerPool.ts:14-83` | Build Planner Spawns/Destroys Worker Pool Per Solve, Screens Incarnon Paths on Main Thread & Lacks Timeout Guards (12/311 Benchmark Timeouts) |
| `E2E-MISSING-4-ROUTES-AND-TOUCH` | `P1` | `M2` | `FEAT-SHELL-NAV` | `verified` | `no` | `scripts/e2e/smoke.mjs:476-495` | Playwright Smoke Suite Omits 4 Canonical Routes, 10 Hash Aliases, Shared Build URLs, WebKit/Firefox, and Mobile Touch Emulation |
| `DATA-PROGRESS-METRICS-STALE` | `P1` | `M2` | `FEAT-FARMING` | `verified` | `no` | `scripts/data/acquisition-overhaul/progress-metrics.v1.json:1-30` | Acquisition Overhaul Ledgers Report Contradictory Route/Recipe Totals and Leave 3 Market-Excluded Rare Resource Blueprints in Unknown/Blocked State |
| `DATA-DEFECT-REGISTRY-OBSOLETE` | `P1` | `M2` | `FEAT-DIAGNOSTICS` | `verified` | `yes` | `src/domain/logic/defectRegistry.ts:70-89` | Runtime defectRegistry.ts Flags Craftable/Dispositioned Items as Missing Acquisition & Diagnostics Workspace Is Buried Under Unlabeled <details> |
| `PERF-BUNDLE-CHUNKS` | `P1` | `M2` | `FEAT-SHELL-NAV` | `verified` | `no` | `vite.config.ts:30-42` | Unpartitioned Vite Chunks, Eager 13-Route Idle Preload & Duplicate Responsive Table/Card DOM Mounts |
| `GOALS-PRIORITY-AND-PICKER` | `P1` | `M3` | `FEAT-GOALS` | `verified` | `no` | `src/pages/Goals.tsx:188-193` | Goals Page Lacks Priority Reordering UI, Deletes Without Undo & Goal Picker Misroutes Mods/Arcanes to addGoalItem |
| `FARM-TRUNCATION-AND-FOCUS` | `P1` | `M3` | `FEAT-FARMING` | `verified` | `no` | `src/pages/Requirements.tsx:273` | Requirements Farming Planner Hard-Truncates at 12 Routes With No Expansion & Hides Keyboard Focus Rings |
| `SYN-NESTED-BUTTONS-AND-NOOP-TRACK` | `P1` | `M3` | `FEAT-SYNDICATES` | `verified` | `yes` | `src/components/syndicates/SyndicatesGrid.tsx:218-228` | SyndicatesGrid Nests Interactive Controls Inside role='button' Cards & Renders Enabled No-Op 'Track' Buttons |
| `SET-TOGGLES-AND-LABELS-A11Y` | `P1` | `M3` | `FEAT-SETTINGS` | `verified` | `no` | `src/pages/Settings.tsx:341-348` | Settings World Event Switches Fail WCAG Focus, Role, Name & 44px Target Size Rules |
| `WS-1999-CALENDAR-RESET-COLLISION` | `P1` | `M2` | `FEAT-WORLD-STATE` | `verified` | `no` | `src/pages/WorldState.tsx:336-360` | 1999 Calendar Modal Keys Completion Without Season/yearIteration Causing Cross-Reset Collisions |
| `MEDIA-MISSING-HIGH-TRAFFIC-ART` | `P2` | `M2` | `FEAT-MEDIA-CATALOG-THUMB` | `verified` | `no` | `src/components/media/CatalogThumb.tsx:83` | High-Traffic Item Surfaces (Farming, Relics, Star Chart Drops, Global Search & Crafting Trees) Omit Helpful Item Thumbnails |
| `BP-SHOTGUN-CHIPFLIP-LEAK` | `P0` | `M3` | `FEAT-BUILD-PLANNER` | `verified` | `no` | `src/domain/catalog/arcaneCatalog.ts:78-85` | Update 45 Shotgun Chipflip Misclassified as Universal Primary Arcane & Parsed as +150% Unconditional Base Damage |
| `DASH-HYDRATOR-INFINITE-LOOP` | `P1` | `M4` | `FEAT-DASHBOARD` | `verified` | `yes` | `src/pages/dashboard/useDashboardData.ts:578-683` | Unmemoized useDashboardData Return Object Triggers Infinite setState Loop in DashboardDataHydrator Under Dev Mode |
| `SET-WORLD-EVENTS-STALE-SELECTOR` | `P1` | `M4` | `FEAT-SETTINGS` | `verified` | `no` | `src/pages/Settings.tsx:336-340` | Settings World Event Category Switches Subscribe Only to Static Getter Function and Never Visually Toggle on Click |
| `INV-ASYNC-FALSE-AVAILABLE-SAFE` | `P0` | `M5` | `FEAT-INVENTORY` | `verified` | `yes` | `src/pages/Inventory.tsx:118-168` | Deferred Inventory Module Load Briefly Returned False 'Available' & False 'SAFE TO SELL' Verdicts and Lacked Retry Recovery |
| `DASH-1HZ-SEARCH-TRANSITION-STARVATION` | `P1` | `M5` | `FEAT-SEARCH-DETAIL` | `verified` | `yes` | `src/components/search/CatalogSearchPalette.tsx:47-191` | 1Hz Full-Tree Clocks in Dashboard, WarframeResetTracker & Closed NotificationBell Starved React 19 Transitions and Spiked Mobile Search Feedback |
| `PERF-STARTUP-PRELOAD-38MB` | `P0` | `M5` | `FEAT-DASHBOARD` | `verified` | `no` | `src/app/pagePreload.ts:1-95` | Eager Startup Route-Chunk Preloading Transferred 40.0 MB of JS on Initial Load & Pushed Constrained Mobile LCP to 6.79s |
| `PERF-PLANNER-6500-ITEM-SCAN` | `P1` | `M5` | `FEAT-FARMING` | `verified` | `no` | `src/domain/logic/sharedRequirementCatalog.ts:602-653` | buildSharedRequirementInput Evaluated Source Access Across All 6,500+ Craftable Items Instead of Active Goal Closure |
| `DEF-INVENTORY-UNDATED-DATE-FILTER` | `P1` | `M2` | `FEAT-CODEX-SPECIALIST-SYNC` | `released` | `no` | `src/pages/Inventory.tsx:1116-1122` | Inventory Release Before/After Filter Admits Every Undated Item |
| `DEF-SEARCH-EXILUS-EXCLUDED` | `P1` | `M1` | `FEAT-CODEX-RELEASE-DATA` | `released` | `no` | `src/domain/search/globalSearch.ts` | Global Search Regex /utilityunlocker/i Excludes Real Exilus Warframe & Weapon Adapter Items and Blueprints |
| `DEF-MOD-TBA-0000-DATE` | `P2` | `M1` | `FEAT-CODEX-RELEASE-DATA` | `released` | `no` | `external/warframe-items/raw/All.json` | Primed Electrified Barrel Carries Upstream Placeholder TBA / 0000-00-00 Release Metadata |
| `DEF-RAW-RELEASE-COVERAGE-GAPS` | `P0` | `M1` | `FEAT-CODEX-RELEASE-DATA` | `released` | `no` | `scripts/generate/generateCodexReleaseIndex.ts` | 18,051 Raw Catalog Entries Lack Upstream Introduced Metadata Across Resources, Relics, Components, Skins, Glyphs, Sigils, Gear & Mods |
| `DEF-INVENTORY-BATCH-BP-MONOGRAM` | `P0` | `M2` | `FEAT-CATALOG-MEDIA-UI-ROLLOUT` | `verified` | `no` | `src/pages/inventory/inventoryTableSection.tsx` | 100x Cipher Blueprint & 100x Squad Restore Blueprints Render '10' Monogram in Inventory While Dossier Displays Cipher Art |
| `DEF-GENERIC-BLANK-BLUEPRINT-OVERWRITE` | `P0` | `M1` | `FEAT-CATALOG-MEDIA-SAME-ORIGIN` | `verified` | `no` | `scripts/generate/generateCatalogMediaManifest.ts` | 1,354 Main Blueprints (Brysko Blueprint, Dabormu Blueprint, Ash Blueprint) Render Blank blueprint.png & Dossier Clips Blueprint.webp Corners |
| `DEF-DEAD-ENEMY-AND-RELIC-FILENAMES` | `P1` | `M1` | `FEAT-CATALOG-MEDIA-SAME-ORIGIN` | `verified` | `no` | `scripts/fetchPublicExportSupplementIcons.mjs` | 638 Enemy.json Filenames & 5 Relic Era Fallback Filenames Return 404 on Upstream WFCD Host |
| `DEF-ACQ-JUDGEMENT-POINTS-ARENAS` | `P0` | `M2` | `FEAT-ACQUISITION-VERIFICATION` | `verified` | `no` | `scripts/lib/judgementPointsAcquisition.ts` | Judgement Points Collapsed to 'Special Gameplay' Without Per-Arena Rathuum Routes or Non-Consumed Balance Semantics |
| `DEF-ACQ-CITRINE-CONFLICT-AND-LINKS` | `P0` | `M2` | `FEAT-ACQUISITION-VERIFICATION` | `verified` | `no` | `scripts/lib/citrineBlueprints.ts` | Citrine Blueprint Mislabeled DE Patch Notes & Tenno-Hub GitHub Root as 'Wiki' and Omitted 8.62%/5.65% vs 9.30%/6.10% Conflict & Crystal Bastion Collection |
| `DEF-CODEX-CATEGORY-PRIME-EXCLUSION-UX` | `P0` | `M3` | `FEAT-CODEX-INCLUSION-EXCLUSION-FILTERS` | `released` | `no` | `src/pages/Codex.tsx` | Codex Category Bubbles Reset on Second Activation Instead of Cycling to Exclude, and Prime & Availability Lacks Multi-Select Exclusion |
| `DEF-CODEX-NOT-MASTERED-DROPS-NA` | `P0` | `M3` | `FEAT-CODEX-INCLUSION-EXCLUSION-FILTERS` | `released` | `no` | `src/domain/codex/codexEngine.ts` | Codex 'Not Mastered' Drops All Items Without Mastery (Mods 1,617->0, Arcanes 191->0) and Misclassifies Modular/Exalted Eligibility |
| `DEF-CODEX-PRIME-CLASSIFICATION-PARITY` | `P0` | `M3` | `FEAT-CODEX-INCLUSION-EXCLUSION-FILTERS` | `released` | `no` | `scripts/generate/generateCodexReleaseIndex.ts` | Codex Prime Classification Diverges Across 1,474 Entries (70 Primed Mods, 577 Prime-Named Cosmetics/Resources, 777 Prime Blueprints/Parts, Vanguard Relics & Live Resurgence) |
| `DEF-ACQ-REAUDIT-PRIMED-BLUNDERBUSS-IRON-WAKE` | `P0` | `M2` | `FEAT-ACQUISITION-VERIFICATION` | `verified` | `no` | `scripts/lib/reconcileCatalogAcquisitionCoverage.ts` | Iron Wake Path Regex Fabricates Flawed Mod Acquisitions for Unreleased Primed Blunderbuss & Expert Mods and Mislabels Daily Tribute Primed Mods |
| `DEF-ACQ-REAUDIT-TRADE-ONLY-AND-RETIRED-FALLBACKS` | `P0` | `M2` | `FEAT-ACQUISITION-VERIFICATION` | `verified` | `no` | `scripts/lib/reconcileCatalogAcquisitionCoverage.ts` | Catch-All Trade-Only and Archived-Game-Record Fallbacks Fabricate Retirement for Magnetic Might, All 7 Lua Drift Mods, Truth's Flame, Mentor's Legacy & Kinbound Mods |
| `DEF-ACQ-REAUDIT-COMPANION-PRECEPT-REGEX` | `P0` | `M2` | `FEAT-ACQUISITION-VERIFICATION` | `verified` | `no` | `scripts/lib/reconcileCatalogAcquisitionCoverage.ts` | Broad /Pet|Sentinel|Beast/i Regex Misclassifies All 17 Beast Claw Weapons, 3 Loid Sentinel Blueprints & 3 Snipetron Parts as Tradable Companion Precept Mods |
| `DEF-ACQ-REAUDIT-GALVANIZED-MELEE-FALSE-EXCLUSION` | `P0` | `M2` | `FEAT-ACQUISITION-VERIFICATION` | `verified` | `no` | `scripts/generate/generateCodexReleaseIndex.ts` | Name-Based /expert/ Exclusion Filter Falsely Excludes Released Update 37 Melee Galvanized Mods (Galvanized Steel, Reflex, Elementalist) from Codex & Acquisition Scope |
| `DEF-ACQ-REAUDIT-SELF-CERTIFICATION-AND-EVIDENCE` | `P0` | `M2` | `FEAT-ACQUISITION-VERIFICATION` | `verified` | `no` | `scripts/buildAcquisitionVerificationLedgers.ts` | Automated Self-Certification, Stats/Generic Wiki Citation Bypass, Ignored Extra Routes, Mislabelled Wiki Links, Untradable Market Links & Artifact Hash/Quest Status Drift |

## API Source Field Accountability (30)

| ID | Source | Path | Disposition | Privacy | Verification | Test ID |
|---|---|---|---|---|---|---|
| `API-WS-DESCENDIA` | `warframestat_worldstate` | `$.descendia.{id,activation,expiry,seed,challenges[]}` | `integrated` | `public_game_data` | `independently_verified` | `WS-DESC-DETAIL-10TH-INFERNUM-4MOD` |
| `API-WS-CONCLAVE` | `warframestat_worldstate` | `$.conclaveChallenges[].{id,title,description,mode,category,expiry,standing}` | `integrated` | `public_game_data` | `independently_verified` | `QA-WORLD-STATE-FEEDS` |
| `API-WS-FLASH-SALES` | `warframestat_worldstate` | `$.flashSales[].{id,item,uniqueName,discount,premiumOverride,regularOverride,isFeatured,isPopular,expiry}` | `integrated` | `public_game_data` | `independently_verified` | `QA-WORLD-STATE-FEEDS` |
| `API-WS-DAILY-DEALS` | `warframestat_worldstate` | `$.dailyDeals[].{id,item,uniqueName,originalPrice,salePrice,total,sold,discount,expiry}` | `integrated` | `public_game_data` | `independently_verified` | `QA-WORLD-STATE-FEEDS` |
| `API-WS-STEEL-PATH` | `warframestat_worldstate` | `$.steelPath.{currentReward,activation,expiry,remaining,rotation[],evergreens[]}` | `integrated` | `public_game_data` | `independently_verified` | `QA-ADD-SP-CALENDAR` |
| `API-WS-VOID-TRADERS` | `warframestat_worldstate` | `$.voidTraders[] & $.voidTrader.schedule[]` | `integrated` | `public_game_data` | `independently_verified` | `QA-WORLD-STATE-FEEDS` |
| `API-WS-CALENDAR` | `warframestat_worldstate` | `$.calendar.{season,yearIteration,activation,expiry,days[].events[]}` | `integrated` | `public_game_data` | `independently_verified` | `QA-WORLD-STATE-FEEDS` |
| `API-WS-ARCHIMEDEAS` | `warframestat_worldstate` | `$.archimedeas[].{id,tag,type,expiry,personalModifiers[],variants[].{missionType,node,deviation,risks[]}}` | `integrated` | `public_game_data` | `independently_verified` | `QA-WORLD-STATE-FEEDS` |
| `API-WS-QTCC` | `warframestat_worldstate` | `$.questToConquerCancer.{count,goal}` | `integrated` | `public_game_data` | `independently_verified` | `QA-WORLD-STATE-FEEDS` |
| `API-WS-DARK-SECTORS` | `warframestat_worldstate` | `$.darkSectors[]` | `intentionally_excluded` | `public_game_data` | `independently_verified` | `QA-WORLD-STATE-FEEDS` |
| `API-WS-NIGHTWAVE-POOL` | `warframestat_worldstate` | `$.nightwave.possibleChallenges[]` | `integrated` | `public_game_data` | `independently_verified` | `QA-ADD-NIGHTWAVE-PLANNER` |
| `API-WS-FISSURES` | `warframestat_worldstate` | `$.fissures[].{id,node,missionType,enemy,tier,tierNum,isStorm,isHard,expiry}` | `integrated` | `public_game_data` | `independently_verified` | `QA-RELIC-PLANNER-OMNIA` |
| `API-ACC-MISSIONS-TIER` | `warframe_account_profile` | `$.Results[].Missions[].Tier` | `integrated` | `local_player_state` | `independently_verified` | `QA-IMPORTS-ROUNDTRIP` |
| `API-ACC-LONGGUNS-POLARITY` | `warframe_account_profile` | `$.Results[].LoadOutInventory.LongGuns[].Polarity[].{Slot,Value}` | `integrated` | `local_player_state` | `independently_verified` | `QA-BUILD-PLANNER-OPTIMIZE` |
| `API-ACC-DAILY-KAHL` | `warframe_account_profile` | `$.Results[].DailyAffiliationKahl` | `integrated` | `local_player_state` | `independently_verified` | `QA-ACCOUNT-PROFILE-TABS` |
| `API-ACC-DAILY-LIBRARY` | `warframe_account_profile` | `$.Results[].DailyAffiliationLibrary` | `integrated` | `local_player_state` | `independently_verified` | `QA-ACCOUNT-PROFILE-TABS` |
| `API-ACC-DAILY-PVP` | `warframe_account_profile` | `$.Results[].DailyAffiliationPvp` | `integrated` | `local_player_state` | `independently_verified` | `QA-ACCOUNT-PROFILE-TABS` |
| `API-ACC-DAILY-NECRALOID` | `warframe_account_profile` | `$.Results[].DailyAffiliationNecraloid` | `integrated` | `local_player_state` | `independently_verified` | `QA-ACCOUNT-PROFILE-TABS` |
| `API-ACC-FOCUS-LENS` | `warframe_account_profile` | `$.Results[].LoadOutInventory.{LongGuns,Pistols,Melee,Suits}[].FocusLens` | `integrated` | `local_player_state` | `independently_verified` | `QA-ACCOUNT-PROFILE-TABS` |
| `API-ACC-POLARIZED` | `warframe_account_profile` | `$.Results[].LoadOutInventory.{LongGuns,Pistols,Melee,Suits}[].Polarized` | `integrated` | `local_player_state` | `independently_verified` | `QA-MASTERY-RANK40` |
| `API-ACC-FEATURES-BITMASK` | `warframe_account_profile` | `$.Results[].LoadOutInventory.{LongGuns,Pistols,Melee,Suits}[].Features` | `integrated` | `local_player_state` | `independently_verified` | `QA-BUILD-PLANNER-OPTIMIZE` |
| `API-ACC-INFESTATION-DATE` | `warframe_account_profile` | `$.Results[].LoadOutInventory.Suits[].InfestationDate.$date.$numberLong` | `integrated` | `local_player_state` | `independently_verified` | `QA-ACCOUNT-PROFILE-TABS` |
| `API-ACC-PRESET-HEAVY` | `warframe_account_profile` | `$.Results[].LoadOutPreset.h.{ItemId.$oid,mod}` | `integrated` | `local_player_state` | `independently_verified` | `QA-ACCOUNT-PROFILE-TABS` |
| `API-ACC-PRESET-NAME` | `warframe_account_profile` | `$.Results[].LoadOutPreset.n` | `integrated` | `local_player_state` | `independently_verified` | `QA-ACCOUNT-PROFILE-TABS` |
| `API-ACC-TITLE-TYPE` | `warframe_account_profile` | `$.Results[].TitleType` | `integrated` | `local_player_state` | `independently_verified` | `QA-ACCOUNT-PROFILE-TABS` |
| `API-ACC-ALIGNMENT` | `warframe_account_profile` | `$.Results[].Alignment.{Alignment,Wisdom} & $.Results[].UnlockedAlignment` | `integrated` | `local_player_state` | `independently_verified` | `QA-PREREQS-SPOILER-SCOPE` |
| `API-ACC-UNLOCKED-OPERATOR` | `warframe_account_profile` | `$.Results[].UnlockedOperator` | `integrated` | `local_player_state` | `independently_verified` | `QA-PREREQS-SPOILER-SCOPE` |
| `API-ACC-SKILL-TREE` | `alecaframe_export` | `$.Results[].LoadOutInventory.{LongGuns,Pistols,Melee}[].{SkillTree,EvolutionProgress}` | `integrated` | `local_player_state` | `independently_verified` | `QA-BUILD-PLANNER-OPTIMIZE` |
| `API-ACC-ITEMID-OID` | `warframe_account_profile` | `$.Results[].LoadOutInventory.{LongGuns,Pistols,Melee,Suits}[].ItemId.$oid` | `structural` | `non_retained_join_key` | `independently_verified` | `QA-IMPORTS-ROUNDTRIP` |
| `API-ACC-CONFIGS-COSMETIC-COLORS` | `warframe_account_profile` | `$.Results[].LoadOutInventory.{LongGuns,Pistols,Melee,Suits}[].Configs[].{pricol,attcol,syancol}` | `intentionally_excluded` | `excluded_cosmetic` | `independently_verified` | `QA-IMPORTS-ROUNDTRIP` |

## Primary Warframe & Standards Research (23)

| ID | Authority | Version | Source | Topic |
|---|---|---|---|---|
| `RES-DE-U41-PATCH` | `digital_extremes` | `41.0.0` | [Link](https://www.warframe.com/en/patch-notes/pc/41-0-0) | Warframe Update 41: The Old Peace — New Gamemode: The Descendia & Resources |
| `RES-DE-HOTFIX-42-0-4` | `digital_extremes` | `42.0.4` | [Link](https://www.warframe.com/en/patch-notes/pc/42-0-4) | Warframe Hotfix 42.0.4 — Dark Refractory Steel Path Completion Rule |
| `RES-WIKI-DESCENDIA` | `warframe_wiki` | `42.0.4` | [Link](https://wiki.warframe.com/w/The_Descendia) | The Descendia Mechanics, Penances, Blessings, Checkpoints & Reward Cadence |
| `RES-WIKI-DARK-REFRACTORY` | `warframe_wiki` | `41.0.0` | [Link](https://wiki.warframe.com/w/Dark_Refractory) | Dark Refractory Navigation Console Access & Prerequisites |
| `RES-WIKI-ROATHE` | `warframe_wiki` | `41.0.0` | [Link](https://wiki.warframe.com/w/Roathe_(Boss)) | Roathe Boss Encounter (Infernum 21) & La Cathedrale Maphica Vendor |
| `RES-DE-DROPTABLES` | `digital_extremes` | `42.0.4` | [Link](https://www.warframe.com/droptables) | Official Digital Extremes Drop Tables — Descendia Transient Reward Pools |
| `RES-WFCD-DESCENDIA-MODEL` | `wfcd` | `7ad78525` | [Link](https://wfcd.github.io/warframe-worldstate-parser/classes/lib_models_Descendia.Descendia.html) | WFCD Worldstate Parser — Descendia & Challenge Schema |
| `RES-WFCD-WORLDSTATE-CLASS` | `wfcd` | `7ad78525` | [Link](https://wfcd.github.io/warframe-worldstate-parser/classes/lib_WorldState.WorldState.html) | WFCD Worldstate Parser — Complete 40-Property WorldState Surface |
| `RES-PUBLIC-EXPORT-REGIONS` | `public_export` | `770729f9` | [Link](https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/770729f942d238a431d9e75df816730dfaf30c1c/ExportRegions.json) | Digital Extremes Public Export — ExportRegions.json Node Graph & Descendia Nodes |
| `RES-WIKI-VOID-TRACES` | `warframe_wiki` | `42.0.0` | [Link](https://wiki.warframe.com/w/Void_Traces) | Void Traces Per-Fissure Drop Range (6-30, Average 18) & Omnia Fissure Era Rules |
| `RES-WIKI-SIMARIS` | `warframe_wiki` | `42.0.0` | [Link](https://wiki.warframe.com/w/Cephalon_Simaris) | Cephalon Simaris Daily Standing Cap Formula |
| `RES-WIKI-CONCLAVE` | `warframe_wiki` | `42.0.0` | [Link](https://wiki.warframe.com/w/Conclave) | Conclave Daily Standing Cap & Daily/Weekly Challenge Rotations |
| `RES-WIKI-SYNDICATES` | `warframe_wiki` | `42.0.0` | [Link](https://wiki.warframe.com/w/Syndicate) | Syndicate Faction Ally/Enemy Multipliers & Kahl's Garrison Stock Currency |
| `RES-WCAG-22` | `public_export` | `WCAG-2.2-REC` | [Link](https://www.w3.org/TR/WCAG22/) | W3C Web Content Accessibility Guidelines (WCAG) 2.2 Level AA |
| `RES-DE-U42-SHADOWGRAPHER` | `digital_extremes` | `42.0.0` | [Link](https://www.warframe.com/en/patch-notes/pc/42-0-0) | Update 42: The Shadowgrapher — Launch Additions, Atramentum Resource & Arcane Battery Fix |
| `RES-DE-HOTFIX-42-0-5-ATRAMENTUM` | `digital_extremes` | `42.0.5` | [Link](https://www.warframe.com/en/patch-notes/pc/42-0-5) | The Shadowgrapher: Hotfix 42.0.5 — Operation: Atramentum Public Launch |
| `RES-DE-HOTFIX-42-0-6-VORUNA-PRIME` | `digital_extremes` | `42.0.6` | [Link](https://www.warframe.com/en/patch-notes/pc/42-0-6) | Voruna Prime: Hotfix 42.0.6 + 42.0.6.1 — Same-Page Hotfix Split, Relics, Augments & Vaulting |
| `RES-DE-HOTFIX-42-0-10-SECURA-LECTA` | `digital_extremes` | `42.0.10` | [Link](https://www.warframe.com/en/patch-notes/pc/42-0-10) | Voruna Prime: Hotfix 42.0.10 — Numeric Segment Ordering (42.0.10 > 42.0.9) & Secura Lecta Change |
| `RES-DE-U43-CONSTELLATIONS` | `digital_extremes` | `43.5.0` | [Link](https://www.warframe.com/en/patch-notes/pc/43-5-0) | Update 43.0 & Update 43.5: Amir's Shockwave — Cycle Boundary & Mixed New/Returning Rewards |
| `RES-DE-CONTENT-POLICY-AND-PUBLIC-EXPORT-IMAGES` | `digital_extremes` | `45.0.5` | [Link](https://www.warframe.com/contentpolicy) | Digital Extremes Content Policy, Public Export Plus ExportImages Contract & GitHub Pages Usage Limits |
| `RES-DE-OFFICIAL-DROPTABLES-2026-12-16` | `digital_extremes` | `45.0.5` | [Link](https://www.warframe.com/droptables) | Digital Extremes Official PC Drop Tables (16 December 2026) & Patch Notes (Update 20.0.0, Update 32.3.0) |
| `RES-WW-AND-FANDOM-THREE-SOURCE-CORPUS` | `fandom_wiki` | `45.0.5` | [Link](https://warframe.fandom.com/wiki/Rathuum?oldid=2649298) | Warframe Wiki (wiki.warframe.com) & Warframe Fandom Archive (warframe.fandom.com) Live Harvest Corpus |
| `RES-WW-PRIME-LEGENDS-AND-MASTERY-ELIGIBILITY` | `warframe_wiki` | `45.0.5` | [Link](https://wiki.warframe.com/w/Prime_Legends?oldid=2835000) | Warframe Wiki Prime Vault, Prime Legends (Update 45 Perita), Vanguard Relics & Mastery Rank Eligibility Rules |

## Architectural & Product Decisions (14)

| ID | Status | Date | Approval Needed | Title |
|---|---|---|---|---|
| `DEC-WORKTREE-ISOLATION` | `accepted` | `2026-12-20` | `no` | Execute Product Overhaul in Isolated Worktree Off Main |
| `DEC-DEV-DASHBOARD-BUILD-GUARD` | `accepted` | `2026-12-20` | `no` | Guard In-App Product Tracker Dashboard Behind Build-Time import.meta.env.DEV |
| `DEC-UNIFIED-CATALOG-THUMB-META` | `accepted` | `2026-12-20` | `no` | Resolve GoalCard and Mastery Item Art Through inventoryMetaLoader Without Re-Bloating Startup JSON |
| `DEC-PERSISTED-STATE-COMPAT` | `accepted` | `2026-12-20` | `no` | Preserve Canonical node:mr/* Keys, Legacy Junction IDs, and ProgressPackSchemaV2 Compatibility |
| `DEC-RESTORE-SYNDICATE-MODAL-DEPTH` | `accepted` | `2026-12-20` | `no` | Restore Full SyndicateDetailsModal Capabilities and Explicit Unknown Tau Rank-Gate Blocking |
| `DEC-DESCENDIA-DEDICATED-WORKFLOW` | `accepted` | `2026-12-20` | `no` | Promote The Descendia From Nested Pulse-Rail Drawer to Full Typed 21-Infernum Workflow |
| `DEC-CODEX-NAV-AND-HIERARCHY` | `accepted` | `2026-12-21` | `no` | Promote Unified Codex (#/codex) as Top-Level Desktop Split-Nav & Mobile Tab While Preserving Specialist Catalogs |
| `DEC-CODEX-RELEASE-PROVENANCE-MODEL` | `accepted` | `2026-12-21` | `no` | Four-Layer Build-Time Release Registry & Exact-Identity Introduction Index With Strict First-Availability Semantics |
| `DEC-CODEX-WORKER-AND-PROJECTION` | `accepted` | `2026-12-21` | `no` | Isolate Unified Codex Filtering & Scoring in Dedicated On-Demand Worker Over Compact Columnar Index |
| `DEC-SAME-ORIGIN-MEDIA-PACK` | `accepted` | `2026-12-22` | `no` | Serve Content-Hashed Same-Origin WebP Artwork (128px Thumb + 288px Detail) via SHA256-Locked GitHub Release Pack |
| `DEC-ACQUISITION-THREE-SOURCE-LEDGERS` | `accepted` | `2026-12-22` | `no` | Enforce Independent Bidirectional Three-Source Online Verification (DE Official + Warframe Wiki + Fandom Archive) with Auditable Ledgers |
| `DEC-CODEX-TRI-STATE-AND-MASTERY-FILTERS` | `accepted` | `2026-12-23` | `no` | Adopt Tri-State Cycling Pills + Sibling +/- Direct Actions + Broad Hide-Mastered Default with Optional Equipment-Only Refinement |
| `DEC-ACQUISITION-REAUDIT-TWO-PASS-RECEIPTS` | `accepted` | `2026-12-23` | `no` | Invalidate Automated Self-Certification and Require Distinct Pass A Blind Research + Pass B Independent Review Receipts with Passage-Level Claim Proof |
| `DEC-ACQUISITION-QUARANTINED-HOLDS` | `accepted` | `2026-12-26` | `no` | Keep exact unresolved release holds outside playable surfaces |

## Performance Budgets (19)

| ID | Workload | P95 Ceiling | Runs | Status |
|---|---|---:|---:|---|
| `PERF-NAV-DESKTOP-COLD` | Desktop cold in-app route switch to usable content | 1500 ms | 30 | `passing` |
| `PERF-NAV-DESKTOP-WARM` | Desktop warm in-app route switch to usable content | 250 ms | 30 | `passing` |
| `PERF-NAV-WARM-LONG-TASK` | Maximum main-thread long task during warm route switch | 120 ms | 30 | `passing` |
| `PERF-NAV-MOBILE-COLD` | Constrained mobile cold in-app route switch to usable content | 2000 ms | 30 | `passing` |
| `PERF-NAV-MOBILE-WARM` | Constrained mobile warm in-app route switch to usable content | 400 ms | 30 | `passing` |
| `PERF-INPUT-FEEDBACK` | Visible input feedback latency on interactive controls | 100 ms | 30 | `passing` |
| `PERF-SEARCH-DESKTOP` | Settled local search and filter results on desktop | 200 ms | 30 | `passing` |
| `PERF-SEARCH-MOBILE` | Settled local search and filter results on constrained mobile | 300 ms | 30 | `passing` |
| `PERF-CWV-LCP` | Initial document Largest Contentful Paint (lab proxy) | 2.5 s | 30 | `passing` |
| `PERF-CWV-INP` | Interaction to Next Paint across primary player journeys (lab proxy) | 200 ms | 30 | `passing` |
| `PERF-CWV-CLS` | Cumulative Layout Shift including lazy CatalogThumb & async data | 0.1 score | 30 | `passing` |
| `PERF-BUILD-OPTIMIZER-BENCH` | Build Planner worker-pool solve time across representative weapon corpus | 5000 ms | 30 | `passing` |
| `PERF-CODEX-FILTER-SETTLE` | Unified Codex Search & Update Filter Settle (Desktop / 4x Mobile) | 300 ms | 30 | `passing` |
| `PERF-FIRST-VIEWPORT-THUMBS-COLD-DESKTOP` | All first-viewport thumbnails visibly correct after rows appear (Cold cache, Desktop 1440x900) | 500 ms | 30 | `passing` |
| `PERF-FIRST-VIEWPORT-THUMBS-WARM-DESKTOP` | All first-viewport thumbnails visibly correct after rows appear (Warm cache, Desktop 1440x900) | 150 ms | 30 | `passing` |
| `PERF-FIRST-VIEWPORT-THUMBS-COLD-MOBILE` | All first-viewport thumbnails visibly correct after rows appear (Cold cache, Mobile 390x844 4x CPU) | 1000 ms | 30 | `passing` |
| `PERF-FIRST-VIEWPORT-THUMBS-WARM-MOBILE` | All first-viewport thumbnails visibly correct after rows appear (Warm cache, Mobile 390x844 4x CPU) | 250 ms | 30 | `passing` |
| `PERF-ACQ-DETAIL-WARM-DESKTOP` | Warm How to Get detail navigation & route paint (Citrine Blueprint / Judgement Points, Desktop 1440x900) | 250 ms | 30 | `passing` |
| `PERF-ACQ-DETAIL-WARM-MOBILE` | Warm How to Get detail navigation & route paint (Citrine Blueprint / Judgement Points, Mobile 390x844 4x CPU) | 400 ms | 30 | `passing` |

## Mandatory Release Gates (18)

| ID | Milestone | Status | Required | Command |
|---|---|---|---|---|
| `GATE-M0-TRACKER-VERIFY` | `M0` | `passing` | `yes` | `npx tsx scripts/verifyProductTracker.ts` |
| `GATE-BUILD-AND-TYPECHECK` | `M0` | `passing` | `yes` | `npx tsc -b && npm run build` |
| `GATE-LINT` | `M0` | `passing` | `yes` | `npm run lint` |
| `GATE-DEV-PROD-EXCLUSION` | `M0` | `passing` | `yes` | `npm run build && node -e "const fs=require('fs'),path=require('path');for(const f of fs.readdirSync('dist/assets')){if(f.endsWith('.js')&&fs.readFileSync(path.join('dist/assets',f),'utf8').includes('FEAT-DEV-TRACKER'))process.exit(1)}"` |
| `GATE-UNIT-TESTS` | `M1` | `passing` | `yes` | `npm test` |
| `GATE-DATA-SNAPSHOTS` | `M2` | `passing` | `yes` | `npm run test:data-refresh && npm run validate:external-data:refresh && npm run validate:data-snapshot && npm run validate:sources` |
| `GATE-CATALOG-PREREQ-AUDITS` | `M2` | `passing` | `yes` | `npm run audit:catalog-search && npm run audit:unknown-sources && npm run audit:prerequisites && npm run audit:acquisition-validation` |
| `GATE-FARMING-AND-SYNDICATES` | `M2` | `passing` | `yes` | `npm run test:farming-data && npm run test:farming-shards && npm run audit:farming-availability && npm run audit:farming-obtainability && npm run validate:farming-production && npm run validate:farming-recommendations && npm run audit:syndicate-integration` |
| `GATE-OPTIMIZER-EXHAUSTIVE` | `M3` | `passing` | `yes` | `npm run test:optimizer-exhaustive && npm run audit:incarnon-path-search && npm run audit:mod-effect-coverage && npm run benchmark:build-planner` |
| `GATE-FARMING-BENCHMARK` | `M3` | `passing` | `yes` | `npm run benchmark:farming-planner` |
| `GATE-FIREBASE-EMULATORS` | `M4` | `passing` | `yes` | `npx --yes firebase-tools@13 emulators:exec --project demo-tenno-hub --only auth,firestore "node scripts/testFirestoreRulesEmulator.mjs"` |
| `GATE-E2E-FULL-MATRIX` | `M4` | `passing` | `yes` | `npm run test:e2e:smoke` |
| `GATE-INDEPENDENT-REVIEW-AND-ROLLBACK` | `M5` | `passing` | `yes` | `git diff origin/main...HEAD && npx tsx scripts/verifyProductTracker.ts` |
| `GATE-CODEX-RELEASE-AUDIT` | `M1` | `passing` | `yes` | `npm run audit:codex-releases && npm run verify:codex-records` |
| `GATE-CATALOG-MEDIA-INTEGRITY` | `M1` | `passing` | `yes` | `npm run validate:catalog-media && npm run verify:dist-budget` |
| `GATE-ACQUISITION-THREE-SOURCE-VERIFICATION` | `M2` | `passing` | `yes` | `npm run audit:acquisition-complete && npm run audit:acquisition-validation && npm run test:e2e:acquisition-verification && npm run benchmark:acquisition-30run` |
| `GATE-ACQUISITION-REAUDIT` | `M2` | `passing` | `yes` | `npx vitest run scripts/__tests__/acquisitionReauditFaultInjection.test.ts && npx tsx scripts/auditAcquisitionOverhaul.ts --candidate && npm run audit:acquisition-complete && npm run audit:acquisition-validation && npm run test:e2e:acquisition-verification && node scripts/e2e/verifyAcquisitionReauditExhaustiveManifest.mjs --mode=priority && node scripts/e2e/verifyDossierWorkbench.mjs && npm run benchmark:acquisition-30run` |
| `GATE-CODEX-FILTER-MATRIX` | `M3` | `passing` | `yes` | `npm run verify:codex-filters` |
