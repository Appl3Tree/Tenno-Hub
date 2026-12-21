# Tenno-Hub Product Overhaul — Implementation Plan

## 1. Verified Baseline & Environment Pinning

All work executes from an isolated Git worktree branched directly from verified `origin/main` without touching the separate working checkout at `/home/u1512563739157004/Repos/Tenno-Hub`.

| Dimension | Verified Baseline Value | Verification Anchor |
|---|---|---|
| Repository | `Appl3Tree/Tenno-Hub` | `git remote -v`, `.github/workflows/deploy.yml` |
| `origin/main` Commit SHA | `f277f0b6a2c2b42d4821ab76ac6c581103292abf` (`f277f0b`) | `git rev-parse origin/main` |
| Live Production `wfpt-build-id` | `f277f0b6a2c2b42d4821ab76ac6c581103292abf` (`f277f0b` injected via `vite.config.ts:8-24`) | Deployed `/Tenno-Hub/` HTML `<meta name="wfpt-build-id">` & `__BUILD_ID__` |
| Isolated Initiative Worktree | `/home/u1512563739157004/Repos/Tenno-Hub-overhaul` | Dedicated worktree; untouched primary repo preserved |
| Initiative Branch | `feat/product-overhaul` (branched at `f277f0b6a2c2b42d4821ab76ac6c581103292abf`) | `git status --branch` |
| Persistent Governing Brief | `docs/product/MASTER_PROMPT.md` | Checked into worktree before code edits |
| Node.js Runtime | `v24.24.0` (`package.json:6` requires `>=24.12.0`; `.github/workflows/deploy.yml:36` pins `24.24.0`) | `node --version` |
| Package Manager | `npm 11.21.3` (`npm ci` clean lockfile install) | `npm --version`, `package-lock.json` |
| Playwright Chromium | `161.0.8219.4` (verified headless desktop `1440×900` + touch-mobile `390×844`) | Playwright runtime check |
| Playwright WebKit | `27.2` (verified headless desktop `1440×900` + touch-mobile `390×844`) | Playwright runtime check |
| Playwright Firefox | `162.0.1` (verified headless desktop `1440×900` + touch-mobile `390×844`) | Playwright runtime check |
| Production Base Path | `/Tenno-Hub/` (`vite.config.ts:29`) | Vite config & GitHub Pages deployment |
| Persisted User Schema | `UserMetaV2` (`schemaVersion: 2`, `src/domain/models/userState.ts:37-41`) + `ProgressPackSchemaV2` (`src/store/progressPack.ts`) | Zustand + Immer store (`src/store/store.ts`) & `src/store/migrations.ts` |

---

## 2. Repeatable Per-Feature Engineering Cycle

Every capability, defect fix, data integration, and approved addition across `M0`–`M5` follows an 8-stage closed loop. Work does not advance to `verified` without passing stages 1–8; a failed adversarial review returns the feature to `active` (`reopened` if previously released).

1. **Observe:** Reproduce the concrete player problem on both a new-player profile (`spoilerProtection: true`, empty save) and a veteran profile (imported synthetic account, active goals, Steel Path unlocked). Answer the player questions: *"What can I do now, why, what will I get, what blocks me, what should I bring, and what changes if I do it?"* Separate raw observation from suspected cause.
2. **Failing Check / Baseline:** Author a deterministic failing unit, integration, or Playwright browser test (or record a 30-run paired latency baseline for performance work) before changing runtime logic. Register expected `QaExpectationCase` IDs and `DefectRecord` entries in the tracker shards.
3. **Design:** Specify domain types, canonical IDs (`src/domain/ids/`), state/migration impact, empty/loading/stale/offline/spoiler/locked states, keyboard/touch/screen-reader behavior (WCAG 2.2 AA, `>=44×44` CSS px touch targets where practical, single scroll container, no hover-only critical info), and rollback compatibility. Record non-trivial tradeoffs as a `DecisionRecord`.
4. **Implement:** Deliver pure domain logic (`src/domain/logic/`), validated boundary adapters (`src/catalog/`, `src/lib/`, `src/utils/`), centralized store actions (`src/store/store.ts`), and responsive UI without duplicate hidden desktop/mobile DOM trees or pointless code comments.
5. **Verify:** Run targeted unit/property tests, TypeScript (`npx tsc -b`), ESLint (`npm run lint`), data/audit validators, and Playwright checks across Chromium (`1440×900` + `390×844` with `hasTouch: true, isMobile: true`), WebKit (`1440×900` + `390×844` touch), and Firefox (`1440×900`), in both `dark` and `light` themes.
6. **Visual Inspection:** Capture deterministic before/after screenshots across desktop, mobile, narrow (`320px`), dense-data, empty, error, and modal states in dark and light themes. Inspect actual rendered images for clipping, overlap, broken/monogram fallbacks, contrast, focus rings, and scroll clamping.
7. **Independent Adversarial Review:** Dispatch a separate reviewer (or execute an isolated adversarial pass) tasked with disproving the fix: testing boundary inputs, rapid cancellation, reload persistence, back/forward history, spoiler leaks, cross-account isolation, and denominator drift. Any reproduced flaw reopens the item.
8. **Tracker Evidence:** Bind passing test IDs, screenshot/trace manifests, research citations (`ResearchRecord` with URL, patch, retrieval date, and input fingerprint), commit SHA, and updated status in the schema-validated tracker shards (`data/product-tracker/`), then regenerate `docs/product/STATUS.md` and pass the tracker verifier.

---

## 3. Milestone Execution Plan (`M0` – `M5`)

### Milestone M0 — Baseline Pinning, Audit Reconciliation, Repository Tracker & Dev-Only Dashboard

- **Player & Maintainer Outcomes:**
  - Historical status claims, route counts, image surface counts, acquisition ledgers, and Account API dispositions are reconciled to exact `f277f0b6` ground truth with zero competing manual counts.
  - A schema-validated, sharded repository tracker (`data/product-tracker/*.json`) and omission-failing verifier (`scripts/verifyProductTracker.ts`) prevent dropped features, orphan defects, silent denominator shrinkage, or unverified claims.
  - Maintainers gain an interactive, `import.meta.env.DEV`-guarded in-app Product Tracker dashboard (`src/dev/tracker/DevTrackerApp.tsx`) with search, drill-down counts, failure/blocker views, coverage matrices, and zero bytes leaked into production bundles.
- **Scope:**
  - Persist `docs/product/MASTER_PROMPT.md`, `docs/product/IMPLEMENTATION_PLAN.md`, `docs/product/AUDIT_RECONCILIATION.md`, and generated `docs/product/STATUS.md`.
  - Implement shared TypeScript/Zod tracker schema (`src/dev/tracker/trackerTypes.ts`, `src/dev/tracker/loadProductTracker.ts`), initial tracker shards (`features`, `defects`, `research`, `decisions`, `api-fields`, `qa-cases`, `performance-budgets`, `release-gates`), and `scripts/verifyProductTracker.ts` with negative-mutation self-tests (deliberately omitting one expected row, control, field, and shard must fail closed).
  - Mount the dev-only tracker route/view strictly behind `import.meta.env.DEV` dynamic import and prove absence from `dist/` bundles, source maps, manifests, and production navigation.
- **Non-Goals:**
  - Mutating persisted player `UserState` schema or altering production player workflows prior to `M1`.
  - Publishing any artifact to `origin/main` or `gh-pages`.
- **Dependencies:**
  - Clean `feat/product-overhaul` worktree at `f277f0b6a2c2b42d4821ab76ac6c581103292abf`; baseline audit outputs from route, media, data-field, acquisition, and Descendia scouts.
- **Parallel Workstreams & File Ownership:**
  - *Workstream M0-A (Plan & Reconciliation Docs):* `docs/product/IMPLEMENTATION_PLAN.md`, `docs/product/AUDIT_RECONCILIATION.md`.
  - *Workstream M0-B (Tracker Schema, Shards & Verifier):* `src/dev/tracker/trackerTypes.ts`, `src/dev/tracker/loadProductTracker.ts`, `data/product-tracker/*.json`, `scripts/verifyProductTracker.ts`, `scripts/__tests__/verifyProductTracker.test.ts`, `docs/product/STATUS.md`.
  - *Workstream M0-C (Dev-Only In-App Dashboard & Production Exclusion Proof):* `src/dev/tracker/DevTrackerApp.tsx`, `src/dev/tracker/__tests__/*`, `import.meta.env.DEV` integration in `src/app/`.
  - *Workstream M0-D (M1 Pure Descendia Domain & Fixtures Early Start):* `src/domain/worldState/descendia.ts`, `src/domain/worldState/__tests__/descendia.test.ts`, sourced 21-floor fixtures.
  - *Integrator (`Main`):* Shared contract alignment, `npx tsc -b`, `npm run lint`, `npm test`, `npm run build`, production bundle exclusion check, and checkpoint commit.
- **Failure Modes & Mitigations:**
  - *Static import of dev tracker leaks shards into production bundle:* Gate dynamic `import()` inside `if (import.meta.env.DEV)` so Rollup dead-code-eliminates the entire `src/dev/` graph; add automated `dist/` grep/AST gate failing on any `DevTracker` or `data/product-tracker` string in production output.
  - *False-green tracker verifier:* Enforce set-equality checks against route/control/field inventories and run negative unit tests asserting non-zero exit when any expected row, control, API path, or shard is removed.
- **Acceptance Tests & Gates:**
  - `npx tsc -b`, `npm run lint`, `npm test`, `npm run build`.
  - `tsx scripts/verifyProductTracker.ts` passes on valid shards and fails on each of the 4 negative omission fixtures (row, control, field, shard).
  - Dev server renders the interactive tracker dashboard; production preview (`dist/`) contains zero tracker code or QA shard payloads.
- **Adversarial Review Criteria:**
  - Attempt to navigate to the dev tracker hash on a production build (`dist/`) and inspect all emitted JS/CSS/map chunks and network requests for leaked tracker symbols.
  - Mutate a shard count, duplicate an ID, or shrink expected routes from 22 to 21 without a decision record and verify immediate verifier failure.
- **Rollback Plan:**
  - Purely additive dev/docs/tooling commit on `feat/product-overhaul`; zero persisted `localStorage` or cloud state changes. Revert commit SHA cleanly if needed; production `origin/main` remains untouched at `f277f0b6`.

---

### Milestone M1 — End-to-End Proof: Complete Descendia Workflow, Media Inventory Fix & Multi-Browser Touch E2E

- **Player Outcomes:**
  - Players can discover **The Descendia** directly from World State (without digging through two nested `<details>` drawers in a 380px rail), Dashboard Live Activities, and the Weekly Reset Tracker.
  - Every weekly rotation renders all **21** ordered Infernums (`1`–`21`), decoded mission objectives (`DT_*`), **all** floor Penances/modifiers and enemy specs with human-readable names and gameplay effects (removing the `.slice(0, 3)` cap and `9px` raw `Co H ...` strings), checkpoint & Protoframe Sanctuary guidance (**Infernum 7 Marie Leroux** Blessings, **Infernum 14 Lyon Allard** Blessings, **Infernum 21 Roathe's Oblivion** boss farm), Normal vs Steel Path reward tracks & local floor/completion progress, Ignia/Maphica/Uriel/Vinquibus/Old Peace Arcane links to Codex Dossiers, spoiler-safe gating (`PR.THE_OLD_PEACE` + Mission Preview note), and honest source-freshness / partial-data indicators.
  - Every Goal card (`GoalCard.tsx`), Mastery planner card (`Mastery.tsx`), Syndicate card (including Tau icons/badges), World State Trader/Darvo/Flash Sale row, Relic Planner row, and Farming Planner item row displays crisp, layout-stable item thumbnails instead of broken 100% monogram fallbacks.
- **Scope:**
  - Normalize `worldState.descendia` in `src/lib/worldStateCache.ts` via pure `src/domain/worldState/descendia.ts` backed by Update 41.0.0 / 42.0.4 patch notes, `ExportRegions.json` (`SolNode253`–`SolNode256`), `dict.en.json`, and `transientRewards.json`.
  - Deliver the complete Descendia UI in World State + Dashboard + Weekly Reset Tracker hints + persisted local Normal/Steel Path progress (preserving `UserState` v2 backward compatibility via optional fields).
  - Fix the `CatalogThumb` data-plumbing bug in `src/pages/goals/GoalCard.tsx:76,101` (`<CatalogThumb>` at `99-105`) and `src/pages/Mastery.tsx:164,182` (`<CatalogThumb>` at `180-186`), hydrating thumbnails from `inventory-item-meta.v1.auto.json.gz`, `wfcd-mods-catalog.auto.json`, and `wfcd-arcanes.auto.json`, and add high-signal thumbnails to `Requirements.tsx`, `Relics.tsx`, `WorldState.tsx` offers, and Tau syndicates.
  - Upgrade E2E harness (`scripts/e2e/`) to cover all **22** canonical routes + `#search-detail` + mobile bottom-bar tabs across **Chromium** and **WebKit** (`1440×900` desktop + `390×844` `hasTouch: true, isMobile: true`) plus desktop **Firefox**, in `dark` and `light` themes, including `WS-DESC-DETAIL` (10th Infernum with 4 modifiers, dossier round-trip preserving scroll/open floor, difficulty switch, reload, reset boundary).
- **Non-Goals:**
  - Fabricating missing floors from another week's rotation when upstream data is partial (partial fixtures like 2-floor `world-state-2026-11-11.json` must explicitly show `2 of 21 Infernums reported by source`).
  - Full Build Planner solver overhaul or full Star Chart topology rewrite (scheduled in `M2`/`M3`).
- **Dependencies:**
  - `M0` tracker shards, `ResearchRecord` entries for Update 41.0.0 / 42.0.4 / `transientRewards.json`, and `src/domain/worldState/descendia.ts`.
- **Parallel Workstreams & File Ownership:**
  - *Workstream M1-A (Descendia Normalization & Store/Reset Wiring):* `src/domain/worldState/descendia.ts`, `src/lib/worldStateCache.ts`, `src/components/resetTracker/resetTrackerWorldStateHints.tsx`, `src/pages/dashboard/LiveActivitiesCard.tsx`, `src/domain/logic/liveOpportunities.ts`.
  - *Workstream M1-B (Descendia World State UI & Truncation Fixes):* `src/pages/WorldState.tsx`, `src/pages/worldState/*` (including removing silent `.slice` caps on Conclave, News, Baro schedule, Bounty rewards, Darvo deals, and Flash Sales so advertised counts always reconcile with reachable rows).
  - *Workstream M1-C (CatalogThumb & Cross-Surface Media Repair):* `src/components/media/CatalogThumb.tsx`, `src/domain/catalog/itemThumbResolver.ts`, `src/pages/goals/GoalCard.tsx`, `src/pages/Mastery.tsx`, `src/pages/Requirements.tsx`, `src/pages/Relics.tsx`, `src/components/syndicates/syndicateData.ts`.
  - *Workstream M1-D (Multi-Browser + Touch Playwright Harness & Visual Evidence):* `scripts/e2e/smoke.mjs`, `scripts/e2e/descendiaAndMedia.spec.mjs`, screenshot/trace manifests, tracker updates.
- **Failure Modes & Mitigations:**
  - *Object URL retention / memory growth in `CatalogThumb`:* Bound in-memory `resolvedObjectUrls` LRU or prefer cached direct/blob URLs with deterministic cleanup and offline/404 fallback tests.
  - *Lazy `inventory-item-meta` race on Mastery/Goals initial paint:* Trigger `ensureInventoryItemMeta()` on mount and subscribe to load completion so thumbnails upgrade smoothly from stable-size monogram frames with `CLS = 0`.
  - *Weekly Monday `00:00 UTC` reset collision:* Scope local Descendia floor/checkpoint state to `(activation, expiry)` window ID so stale completions never carry into a new weekly rotation while keeping prior reset history intact.
- **Acceptance Tests & Gates:**
  - Unit tests covering 21-floor full rotation, 2-floor partial fixture (`world-state-2026-11-11.json`), `>3` modifiers, `0` modifiers, duplicate challenge keys across floors, out-of-order/missing floors, unknown `DT_*`/`CoH*` keys, expired/stale/offline snapshots, and `23:59:59Z → 00:00:00Z` Monday reset transition.
  - `WS-DESC-DETAIL` E2E test + image decode/naturalWidth assertions (`img.complete && img.naturalWidth > 0` for valid catalog art; legible monogram on simulated CDN 404/offline) across Chromium & WebKit desktop/touch-mobile + Firefox desktop in dark & light themes.
- **Adversarial Review Criteria:**
  - Independent player walkthrough: using *only* the rendered UI on mobile (`390×844` touch) and desktop (`1440×900`), explain this week's Infernum 10 objective & all 4 modifiers, Infernum 7/14/21 checkpoints, Normal vs Steel Path rewards, time remaining, and source freshness; navigate to Uriel/Maphica dossier and back without losing open floor or scroll offset.
  - Verify `spoilerProtection: true` hides spoilers for pre-Old-Peace players while explaining unlock prerequisites safely.
- **Rollback Plan:**
  - Optional Descendia progress state uses additive, default-safe fields in `UserState` v2; older `f277f0b6` clients ignore unknown optional properties cleanly via Zustand/Progress Pack parsing, and `ProgressPackSchemaV2` round-trips without data loss.

---

### Milestone M2 — Shared Data, Acquisition, Account API, Navigation, Accessibility & Performance Foundations

- **Player Outcomes:**
  - Every meaningful Account API, AlecaFrame, and World State field powers a real, verified player capability (accurate Simaris/Conclave/Kahl daily standing caps, equipped Focus Lens conversion hints, Catalyst/Reactor/Exilus/Arcane Adapter & Forma/polarity pre-fill into Build Planner, Helminth Cyst 7-day maturity badge, Honoria title & Loadout name display, Drifter/Railjack unspent Intrinsic pool affordability, and Incarnon `SkillTree`/`EvolutionProgress` support).
  - Acquisition ledgers (`progress-metrics.v1.json`, `candidate-summary.v1.json`, `remaining-item-dispositions.v1.json`) and runtime `defectRegistry.ts` reconcile to a single deterministic snapshot with zero phantom `missing-acquisition` warnings on craftable/dispositioned items and explicit `retired` handling for the 3 Market-excluded raid resource blueprints (`ControlModule`, `Gallium`, `Morphics`).
  - Every modal, drawer, tablist, focus ring, touch target, and responsive breakpoint meets WCAG 2.2 AA, and production bundle/navigation performance meets strict cold/warm p95 budgets without shipping benchmark HTML inputs in `dist/`.
- **Scope:**
  - Reconcile and upgrade the 368 Account API paths + `SkillTree`/`EvolutionProgress` + 40 World State properties (`src/domain/account/*`, `src/utils/profileImport.ts`, `src/utils/alecaFrameImport.ts`, `scripts/reportAccountFunctionalCoverage.mjs`, `scripts/validateAccountAcceptance.mjs`).
  - Reconcile acquisition generators/validators (`scripts/reportAcquisitionProgress.ts`, `scripts/auditFullAcquisitionValidation.ts`, `src/domain/logic/defectRegistry.ts`) and Tau vendor rank-gate cross-references (`src/domain/catalog/syndicates/vendorEntries/tau.ts`).
  - Build shared `useAccessibleDialog` (focus trap, Escape on topmost layer, body scroll lock, focus restoration, `aria-labelledby`) and migrate all 6 non-compliant modals/drawers (`StarChartModal`, `SyndicateModal`, `WorldState` 1999 Calendar, `CustomRivenModal`, `HandbookDocsShell` mobile drawer, `IntrinsicsPanel`).
  - Standardize `focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]`, `>=44×44` mobile touch targets, `>=11px` typography floor, semantic light/dark tokens, and single-mount responsive rendering (`useIsDesktop` replacing simultaneous `hidden md:block` + `md:hidden` tables in `AccountProfile.tsx` and `Goals.tsx`).
  - Remove benchmark HTML entry points from production `vite.config.ts` `rollupOptions.input` (keeping benchmark scripts runnable in dedicated benchmark mode), split oversized chunks (`loadFullCatalog`, `Diagnostics`), and establish 30-run paired latency baselines across routes and workloads.
- **Non-Goals:**
  - Altering upstream raw files in `external/` without `npm run update:data:check` and deterministic `npm run generate:data` verification.
  - Adding third-party UI component libraries when focused native hooks solve dialog/focus/responsive behavior cleanly.
- **Dependencies:**
  - `M0` field/defect shards and `M1` E2E multi-browser harness.
- **Parallel Workstreams & File Ownership:**
  - *Workstream M2-A (Account API & AlecaFrame Field Upgrades):* `src/domain/account/*`, `src/utils/profileImport.ts`, `src/utils/alecaFrameImport.ts`, `scripts/reportAccountFunctionalCoverage.mjs`, `scripts/validateAccountAcceptance.mjs`, `docs/account-api-functional-coverage.md`.
  - *Workstream M2-B (Acquisition & Defect Registry Unification):* `src/domain/logic/defectRegistry.ts`, `scripts/reportAcquisitionProgress.ts`, `scripts/lib/auditRareResourceBlueprints.ts`, `scripts/data/acquisition-overhaul/*`.
  - *Workstream M2-C (Shared Accessibility, Navigation & Design Primitives):* `src/ui/hooks/useAccessibleDialog.ts`, `src/ui/hooks/useMediaQuery.ts`, `src/app/*`, `src/styles.css`, modal/focus/touch-target upgrades across shared chrome.
  - *Workstream M2-D (Bundle Hygiene & Performance Instrumentation):* `vite.config.ts`, `src/app/pagePreload.ts`, `scripts/benchmarkRoutePerf.mjs`.
- **Failure Modes & Mitigations:**
  - *Snapshot drift during data regeneration:* Run `npm run generate:data`, `npm run validate:data-snapshot`, `npm run audit:acquisition-validation`, and `npm run test:farming-data` sequentially under single-integrator control; fail closed on any unexplained route loss.
  - *Nested modal Escape collision (e.g., SearchDetail opened from inside SyndicateModal or StarChartModal):* Maintain an explicit modal stack in `useAccessibleDialog` so `Escape` and backdrop clicks dismiss only the topmost active layer and restore focus to the exact trigger inside the parent modal.
- **Acceptance Tests & Gates:**
  - Fixture-perturbation tests for every upgraded Account API and World State field (mutating or omitting each field asserts the exact downstream UI/planner delta; mutating excluded cosmetic fields asserts zero progression side effects).
  - `npm run validate:external-data`, `npm run validate:data-snapshot`, `npm run validate:sources`, `npm run audit:acquisition-validation`, `npm run audit:unknown-sources`, `npm run test:farming-data`.
  - Automated axe/WCAG + keyboard Tab-trap/Escape/focus-restoration E2E suite across all dialogs and breakpoints (`320`, `360`, `390`, `412`, `768`, `1024`, `1280`, `1440`, `1920`).
  - 30-run cold/warm navigation p95 within `1,500 ms / 250 ms` desktop (`120 ms` max warm long task) and `2,000 ms / 400 ms` constrained mobile.
- **Adversarial Review Criteria:**
  - Import conflicting synthetic accounts A and B, legacy v1 saves, and explicit-zero inventory/standing snapshots; attempt to fund syndicate purchases from stale rank balances or leak account A's observations into B.
  - Stack `#search-detail` over an open page modal, navigate nested crafting links, press `Escape` / browser Back repeatedly, and verify zero focus loss to `document.body`.
- **Rollback Plan:**
  - Keep `ProgressPackSchemaV2` and `localStorage` v2 backward-compatible (additive optional fields only; automatic pre-migration/pre-reset backup snapshot retained in `localStorage` so downgrading to `f277f0b6` preserves all core user data).

---

### Milestone M3 — Complete Product Area Overhaul, Recovered Historical Depth & Validated Additions

- **Player Outcomes:**
  - Every one of the **22** canonical pages + `#search-detail` Codex overlay delivers complete, accurate Warframe guidance with zero lost historical features, zero silent truncations, and full keyboard/touch parity.
  - **Star Chart:** Authoritative DE `ExportRegions.json` node topology, fixed Proxima & Tau `dropMetaLookup` (`All (0)` bug eliminated), visible Tau node labels, canonical Duviri Circuit sync (`node:mr/duviri/the-circuit`), working mobile/desktop inspector scrolling, collision-free zoomed labels, and real DE Junction tasks & rewards.
  - **Syndicates & Prerequisites:** Restored full Offerings browser (6 sorts, ownership/access/category/vendor filters, explicit unknown-rank-gate badges on the 76 Helamek/Catulast offerings, rank-up sacrifice checklists & cost rollups, days-to-max & negative-rank escape math, Allied/Opposed/Enemy pills), corrected Easy-3 Balance Guide math, Tau spoiler protection (`Fornax Alliance`/`Cleaving Glaive`), and Prerequisites Quest-vs-System scope filters + spoiler veils.
  - **Goals, Farming, Relics, Mastery & Arsenal:** Goal reordering/priority controls + Undo toast, multi-goal shared-component shortage invariant (`need 3 + need 2 - stock 4 = unmet 1`), expandable route lists in `Requirements.tsx`, corrected Omnia Fissure rules (excludes Requiem) and Void Trace math (`6–30`, avg `18/run`), and consistent Inventory/Mods/Arcanes/SearchDetail sync.
  - **Build Planner:** Persistent warm `OptimizerWorkerPool` with per-job timeouts, live worker progress heartbeats, off-main-thread Incarnon screening, imported polarity/Catalyst/Incarnon integration, clear finite-TTK/DPS assumption explanations, and resolution of the 12/311 exhaustive optimizer timeout cases without reducing search quality.
  - **Portau, Komi, Handbook, Imports/Cloud & Settings/Diagnostics:** Full keyboard/button playability + Undo in Portau Solver (including Jokers), valid single `<main>` + official `wiki.warframe.com/w/Komi` link + worker rollouts in Komi Solver, accessible mobile drawer + restored reading scroll position in Handbook, first-class reachable Diagnostics workspace (deduplicating the two Defect Registry sections), and verified evidence-backed additions (8-week Steel Path Honors rotation calendar from `steelPath.rotation`, Nightwave weekly cred/standing planner, explainable session recommendations).
- **Scope:**
  - Independent per-area completion across all 18 product groups in `MASTER_PROMPT.md` §7 plus evidence-backed additions evaluated against source reliability, non-duplication, accessibility, and performance.
- **Non-Goals:**
  - Speculative schedules not backed by live `WorldState` or deterministic DE rotation math; weakening Build Planner search space or raising benchmark timeouts to mask slowness.
- **Dependencies:**
  - `M2` shared dialog/focus/responsive primitives, unified account/acquisition models, and 30-run performance harness.
- **Parallel Workstreams & File Ownership:**
  - *Workstream M3-A (Star Chart & Prerequisites):* `src/domain/catalog/starChart/*`, `src/domain/logic/starChartProgression.ts`, `src/pages/StarChart.tsx`, `src/pages/starChart/*`, `src/pages/Prerequisites.tsx`.
  - *Workstream M3-B (Syndicates, Account Profile, Intrinsics & Challenges):* `src/pages/Syndicates.tsx`, `src/components/syndicates/*`, `src/pages/AccountProfile.tsx`, `src/domain/account/accountProfileFormatters.ts`, `src/pages/Intrinsics.tsx`, `src/components/intrinsics/*`, `src/pages/Challenges.tsx`.
  - *Workstream M3-C (Goals, Mastery, Farming, Relics, Inventory/Mods/Arcanes & SearchDetail):* `src/pages/Goals.tsx`, `src/pages/goals/*`, `src/pages/Mastery.tsx`, `src/pages/Requirements.tsx`, `src/pages/Relics.tsx`, `src/pages/relics/*`, `src/pages/Inventory.tsx`, `src/pages/inventory/*`, `src/pages/Mods.tsx`, `src/pages/mods/*`, `src/pages/Arcanes.tsx`, `src/pages/SearchDetail.tsx`.
  - *Workstream M3-D (Build Planner & Optimizer Engine):* `src/domain/logic/buildOptimizer*.ts`, `src/domain/logic/damageCalc.ts`, `src/workers/*`, `src/pages/BuildPlanner.tsx`, `src/pages/tools/ModBuilder.tsx`, `src/pages/tools/modBuilder*.ts*`.
  - *Workstream M3-E (Mini Games, Handbook, World State Additions, Imports/Cloud & Settings/Diagnostics):* `src/pages/tools/PortauSolver.tsx`, `src/pages/tools/KomiSolver.tsx`, `src/pages/Handbook.tsx`, `src/pages/handbook/*`, `src/pages/WorldState.tsx` (Steel Path rotation calendar & Nightwave planner), `src/pages/Imports.tsx`, `src/cloud/*`, `src/pages/Settings.tsx`, `src/pages/Diagnostics.tsx`.
- **Failure Modes & Mitigations:**
  - *Persisted Duviri Circuit key migration (`node:duviri/circuit` → `node:mr/duviri/the-circuit`):* Add an idempotent forward migration in `src/store/migrations.ts` copying any truthy `node:duviri/circuit` Normal/SP flag onto `node:mr/duviri/the-circuit` without deleting user history.
  - *Optimizer state-explosion on high-fire-rate multishot status weapons:* Optimize `mergeEncounterPoolStates` and state-key allocation in `src/domain/logic/` using compact typed keys while verifying identical numerical outputs against exact small-space oracles and the 311-case exhaustive suite.
- **Acceptance Tests & Gates:**
  - `npm test`, `npm run test:optimizer-exhaustive` (`311/311` passing within strict per-case ceilings), `npm run benchmark:build-planner`, `npm run benchmark:farming-planner` (`1/5/10/20/25`-goal corpus), `npm run audit:incarnon-path-search`, `npm run audit:mod-effect-coverage`, `npm run audit:syndicate-integration`, `npm run audit:prerequisites`, `npm run test:firebase-emulators`.
  - Connected multi-page journey E2E tests (new player spoiler-safe unlock; returning player import/conflict/backup round-trip; veteran multi-goal shortage + vaulted relic + vendor + Build Planner missing-mod farm; Monday `00:00 UTC` weekly reset across World State, Bell, Dashboard, and Reset Tracker).
- **Adversarial Review Criteria:**
  - Complete a full game of Portau (including playing a Joker to capture/steal and undoing moves) and Komi (`5×5` and `9×9`) using **keyboard only** (`Tab`, `Shift+Tab`, `Enter`, `Space`, Arrow keys) with zero pointer events.
  - Verify shared-component goal shortage math (`3 + 2` needed, `4` owned → `1` unmet total across priority swaps; `5` owned → `0` unmet; Undo + reload restores exact state).
  - Verify Requiem-only relic filter shows `0` Omnia fissures while Lith/Meso/Neo/Axi filters include active Omnia fissures.
- **Rollback Plan:**
  - Each subsystem lands as an atomic commit on `feat/product-overhaul` with independent unit/E2E gates and additive store migrations; any regressed subsystem can be reverted without unwinding sibling areas.

---

### Milestone M4 — Release Candidate Freeze, Exhaustive Record/Control Matrix, Performance & Rollback Rehearsal

- **Player & Maintainer Outcomes:**
  - One frozen integrated candidate SHA passes exhaustive finite record/control enumeration, multi-browser/device/theme visual verification, 30-run paired performance gates, data snapshot integrity, migration/backup round-trips, and rehearsed rollback to `f277f0b6`.
- **Scope:**
  - Freeze code and generated data on `feat/product-overhaul`; bind external QA run manifests by candidate SHA so recording evidence never dirty-loops the tested commit.
  - Execute partitioned exhaustive record/control enumeration (`MASTER_PROMPT.md` §9) across desktop (`1440×900`) and touch-mobile (`390×844`) in **Chromium** and **WebKit** (`dark` + `light`), desktop **Firefox** regression, plus responsive layout sweeps at `320`, `360`, `412`, `768`, `1024`, `1280`, and `1920` CSS px widths (portrait & landscape) and `400%` zoom reflow.
  - Run all package data, farming, syndicate, search, optimizer, Firebase emulator, migration, and paired 30-run performance benchmarks.
  - Rehearse full rollback: load a save/Progress Pack exported by the `M4` candidate into a clean preview built from baseline `f277f0b6a2c2b42d4821ab76ac6c581103292abf` and confirm zero crash, zero silent progress wipe, and clean re-upgrade.
- **Non-Goals:**
  - Unreviewed feature additions after candidate freeze; masking intermittent/flaky failures via blind retries without root-cause diagnosis and repeated clean runs.
- **Dependencies:**
  - All `M0`–`M3` features `implemented` with `0` open `P0`/`P1` defects in `data/product-tracker/`.
- **Parallel Workstreams & File Ownership:**
  - *Workstream M4-A (Sharded Exhaustive Record/Control Runner — Chromium & WebKit):* Deterministic shard runners writing external run manifests keyed by candidate SHA.
  - *Workstream M4-B (Visual Diff, Contrast, Typography & Assistive-Tech Audit):* Before/after screenshot comparison and WCAG 2.2 AA audit across all 22 routes + overlays in dark & light themes.
  - *Workstream M4-C (30-Run Paired Performance & Optimizer/Farming Benchmarks):* Cold/warm route latency, LCP/INP/CLS lab checks, memory/long-task profiling, `benchmark:build-planner`, `benchmark:farming-planner`.
  - *Workstream M4-D (Migration, Offline/Stale/Chunk-Upgrade & Rollback Rehearsal):* Old HTML requesting replaced lazy chunks, multi-tab sync, corrupt/oversized import rejection, and `M4 ↔ f277f0b6` save compatibility proof.
- **Failure Modes & Mitigations:**
  - *Shard crash, timeout, or partial denominator:* `verifyProductTracker.ts` compares expected vs attempted/passed ID sets across all shards and fails closed on any missing, skipped, flaky, stale, or crashed shard.
  - *Upstream `origin/main` movement during `M4`:* Recheck `git fetch origin main` before PR finalization; if `origin/main` advanced past `f277f0b6`, rebase/merge cleanly, regenerate data if needed, and rerun the full `M4` gate suite on the new tree.
- **Acceptance Tests & Gates:**
  - 100% of mandatory commands in `MASTER_PROMPT.md` §11 green on the exact candidate SHA:
    - `npm ci`, `npx tsc -b`, `npm run lint` (`0` errors, `0` warnings), `npm run build`, `npm test`, `npm run test:optimizer-exhaustive`.
    - `npm run test:data-refresh`, `npm run validate:external-data`, `npm run validate:data-snapshot`, `npm run validate:sources`, `npm run audit:catalog-search`, `npm run audit:unknown-sources`, `npm run audit:prerequisites`, `npm run audit:acquisition-validation`.
    - `npm run test:farming-data`, `npm run test:farming-shards`, `npm run audit:farming-availability`, `npm run audit:farming-obtainability`, `npm run validate:farming-production`, `npm run validate:farming-recommendations`, `npm run audit:syndicate-integration`.
    - `npm run audit:incarnon-path-search`, `npm run audit:mod-effect-coverage`, `npm run benchmark:build-planner`, `npm run benchmark:farming-planner`, `npm run test:firebase-emulators`, `npm run test:e2e:smoke`, plus exhaustive multi-browser QA shards and `tsx scripts/verifyProductTracker.ts --release`.
- **Adversarial Review Criteria:**
  - Independent release auditor reviews every exclusion, quarantined route, `intentionally_excluded` API field, performance p95 delta, and visual diff crop, attempting to find any untested reachable control, console/network/image error, or dev-dashboard leak in `dist/`.
- **Rollback Plan:**
  - Candidate remains on `feat/product-overhaul` until every `M4` gate is simultaneously green; `origin/main` is still untouched. Rollback rehearsal script documents exact `git revert -m 1 <merge-sha>` procedure that triggers `.github/workflows/deploy.yml` cleanly.

---

### Milestone M5 — Authorized PR Merge, Protected GitHub Pages Release & Live Production Verification

- **Player & Maintainer Outcomes:**
  - The verified overhaul ships to `https://appl3tree.github.io/Tenno-Hub/` via the repository's protected GitHub Actions workflow, live production matches the verified candidate SHA, QA/dev tooling is provably absent from live assets, and durable regression gates + tracker records remain clean for future contributors.
- **Scope:**
  - Open PR from `feat/product-overhaul` to `main` containing before/after evidence, exact coverage totals by dimension, benchmark comparisons, migration/privacy notes, and rehearsed rollback instructions.
  - Confirm all GitHub Actions PR checks pass, merge to `main` under repository protections, and monitor `.github/workflows/deploy.yml` (`actions/upload-pages-artifact@v5` → 3-check artifact settle loop → `actions/deploy-pages@v5`) plus post-push validation workflows to `success`.
  - Run live read-only synthetic verification against `https://appl3tree.github.io/Tenno-Hub/` on desktop and touch-mobile (Chromium & WebKit, fresh context + simulated warm-cache client): assert live `wfpt-build-id` matches merged `main` short SHA, `/Tenno-Hub/` asset base resolves all lazy chunks and `.json.gz` catalogs with `200`, deep links (`#/world-state`, `#/star-chart`, `#/build-planner?b=...`, `#search-detail?...`) work, World State live feed + Descendia render cleanly, dev tracker is `404`/absent, and zero real player/cloud accounts are touched.
  - Record final release commit, workflow run URLs, and `released` states in the tracker documentation.
- **Non-Goals:**
  - Running `npm run deploy` (`gh-pages -d dist`) manually (strictly prohibited by `MASTER_PROMPT.md` §11 — deployment must flow exclusively through `.github/workflows/deploy.yml`), force-pushing `main`, or writing to real Firebase/Google Drive user accounts.
- **Dependencies:**
  - 100% green `M4` candidate and passing GitHub Actions checks on the PR head SHA.
- **Parallel Workstreams & File Ownership:**
  - Single-integrator execution (`Main`) owns PR creation, merge, workflow monitoring, live read-only verification, and final release ledger update.
- **Failure Modes & Mitigations:**
  - *GitHub Pages artifact settle race or CDN propagation delay:* `.github/workflows/deploy.yml:62-97` already enforces 3 consecutive 5-second artifact visibility checks; live verifier polls `<meta name="wfpt-build-id">` with cache-busting and normal headers until CDN serves the new build ID, then tests warm-cache reload upgrades.
  - *Live regression detected post-deploy:* Immediately halt further changes, assess blast radius, execute rehearsed `git revert -m 1 <merge-sha>` PR/push through normal branch protections to trigger `.github/workflows/deploy.yml` back to `f277f0b6` behavior, verify live recovery and saved-data preservation, reopen the defect in `data/product-tracker/`, fix on a branch, and re-run `M4` before re-releasing.
- **Acceptance Tests & Gates:**
  - All GitHub Actions workflows on `main` succeed (`Deploy to GitHub Pages`, `Browser E2E smoke validation`, `Account integration validation`, `Farming Planner validation`, plus new tracker/matrix gates).
  - Live `SMOKE_BASE_URL=https://appl3tree.github.io/Tenno-Hub/` read-only multi-browser verification passes with `0` console/page/HTTP/image errors and verified absence of `DevTracker` artifacts.
- **Adversarial Review Criteria:**
  - Cold-load and warm-reload live `https://appl3tree.github.io/Tenno-Hub/` in Chromium and WebKit mobile/desktop, test deep links directly, inspect live network waterfall and bundle chunks, and confirm zero outbound writes to third-party/player endpoints during synthetic session checks.
- **Rollback Plan:**
  - Rehearsed protected revert commit on `main` (`git revert -m 1 <merge_commit_sha>`) re-runs `.github/workflows/deploy.yml` (Node `24.24.0`, `npm ci`, `npm run build`, `actions/deploy-pages@v5`) to restore `f277f0b6` code while preserving backward-compatible `UserState` v2 local saves and `ProgressPackSchemaV2` backups.
