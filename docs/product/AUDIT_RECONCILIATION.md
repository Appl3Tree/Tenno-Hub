# Tenno-Hub Baseline Audit Reconciliation (`f277f0b6a2c2b42d4821ab76ac6c581103292abf`)

This document reconciles historical documentation, prior audit claims, and competing repository ledgers against the verified source code at commit `f277f0b6a2c2b42d4821ab76ac6c581103292abf` in `/home/u1512563739157004/Repos/Tenno-Hub-overhaul`.

---

## Section 1 — Route & Navigation Reconciliation

### 1.1 Exact Canonical Counts

| Routing Layer | Source File & Lines | Exact Count | Reconciliation Notes |
|---|---|---|---|
| `PageKey` Type Union | `src/domain/models/userState.ts:10-35` | **24** variants | Includes 22 primary workspace keys plus legacy alias `"relics"` and modal pseudo-key `"search_detail"`. |
| `PAGE_TO_SLUG` Map | `src/app/routeHash.ts:5-30` | **24** keys → **22** distinct canonical slugs | `relics` normalizes to `"relic-planner"` (`normalizePageKey`, line 74); `search_detail` normalizes to `"dashboard"` (line 75). |
| `SLUG_TO_PAGE` Map | `src/app/routeHash.ts:32-65` | **32** keys (**22** canonical + **10** aliases) | Resolves `#/<slug>` case-insensitively via `parseRouteHash` (`routeHash.ts:102-115`). |
| `NAV_ROUTES` Array | `src/app/routes.ts:16-46` | **22** entries | `handbook` sets `hiddenInSidebar: true` (`line 27`); `diagnostics` sets `hiddenInNav: true` (`line 45`). `SEARCH_DETAIL_ROUTE` (`lines 48-53`) is exported separately. |
| `PAGE_LOADERS` / `PAGE_KEY_TO_LOADER` | `src/app/pagePreload.ts:7-57` | **22** lazy loaders (**24** `PageKey` mappings) | `diagnostics` maps to `"settings"` (`line 47`) rather than preloading `src/pages/Diagnostics.tsx`; `relics` maps to `"relic_planner"` (`line 56`). |
| `TOP_NAV_GROUPS` (Desktop Menus & Mobile `More` Sheet) | `src/app/layout/TopNavMenus.tsx:15-42` | **6** groups / **21** route buttons | `Live` (2), `Progression` (7), `Arsenal` (4), `Farm & Plan` (3), `Tools` (3), `System` (2). Omits `diagnostics`. |
| `MobileBottomNav` Bar | `src/app/layout/MobileBottomNav.tsx:53-138` | **5** bar buttons (**4** direct routes + `More` dialog) | Direct tabs: `Today` (`dashboard`), `Arsenal` (`inventory`), `Farm` (`requirements`), `Star Chart` (`starchart`), plus `More` (`lines 140-237`) rendering all 21 `TOP_NAV_GROUPS` routes. |
| `smoke.mjs` `desktopRoutes` | `scripts/e2e/smoke.mjs:481-499` | **17** menu-walked routes | Omits `Intrinsics`, `Portau Solver`, `Komi Solver`, `Tenno's Handbook` (tested separately via Topbar book icon at `line 766`), and `Diagnostics`. |
| `smoke.mjs` `fullRouteMatrix` | `scripts/e2e/smoke.mjs:501-520` | **18** hash routes | Omits **4** of the 22 canonical slugs: `#/intrinsics`, `#/portau-solver`, `#/komi-solver`, and `#/diagnostics`. |

### 1.2 Complete 24 `PageKey` → 22 Canonical Slug & Navigation Matrix

| # | `PageKey` (`userState.ts:10-35`) | Canonical Slug (`routeHash.ts:5-30`) | Non-Canonical `SLUG_TO_PAGE` Aliases (`routeHash.ts:32-65`) | Rendered Component (`App.tsx:37-63`) | Desktop Nav Group (`TopNavMenus.tsx:15-42`) | Mobile Reachability (`MobileBottomNav.tsx`) | In `smoke.mjs` `fullRouteMatrix`? |
|---:|---|---|---|---|---|---|---|
| 1 | `dashboard` | `dashboard` | — | `Dashboard` | `Live` | Bottom tab `Today` + `More` | Yes (`#/dashboard`) |
| 2 | `world_state` | `world-state` | `world_state` | `WorldState` | `Live` | `More` sheet | Yes (`#/world-state`) |
| 3 | `goals` | `goals` | — | `Goals` | `Progression` | `More` sheet | Yes (`#/goals`) |
| 4 | `mastery` | `mastery` | — | `Mastery` | `Progression` | `More` sheet | Yes (`#/mastery`) |
| 5 | `prereqs` | `prereqs` | `prerequisites` | `Prerequisites` | `Progression` | `More` sheet | Yes (`#/prereqs`) |
| 6 | `syndicates` | `syndicates` | — | `Syndicates` | `Progression` | `More` sheet | Yes (`#/syndicates`) |
| 7 | `intrinsics` | `intrinsics` | — | `Intrinsics` | `Progression` | `More` sheet | **NO (Omitted)** |
| 8 | `challenges` | `challenges` | — | `Challenges` | `Progression` | `More` sheet | Yes (`#/challenges`) |
| 9 | `account_profile` | `account-profile` | `account_profile` | `AccountProfile` | `Progression` | `More` sheet | Yes (`#/account-profile`) |
| 10 | `handbook` | `handbook` | — | `Handbook` | `Tools` + Topbar book button | `More` sheet + Topbar book button | Yes (`#/handbook`) |
| 11 | `inventory` | `inventory` | — | `Inventory` | `Arsenal` | Bottom tab `Arsenal` + `More` | Yes (`#/inventory`) |
| 12 | `mods` | `mods` | — | `Mods` | `Arsenal` | `More` sheet | Yes (`#/mods`) |
| 13 | `arcanes` | `arcanes` | — | `Arcanes` | `Arsenal` | `More` sheet | Yes (`#/arcanes`) |
| 14 | `starchart` | `star-chart` | `starchart` | `StarChart` | `Arsenal` | Bottom tab `Star Chart` + `More` | Yes (`#/star-chart`) |
| 15 | `requirements` | `farming` | `requirements` | `Requirements` | `Farm & Plan` | Bottom tab `Farm` + `More` | Yes (`#/farming`) |
| 16 | `relic_planner` | `relic-planner` | `relic_planner`, `relics` | `RelicPlanner` (`Relics.tsx`) | `Farm & Plan` | `More` sheet | Yes (`#/relic-planner`) |
| 17 | `relics` *(legacy `PageKey` alias)* | `relic-planner` *(shared)* | *(shares #16)* | `RelicPlanner` (`Relics.tsx`) | *(Normalized to `relic_planner`)* | *(Normalized to `relic_planner`)* | *(Alias of #16)* |
| 18 | `build_planner` | `build-planner` | `build_planner` | `BuildPlanner` (`ModBuilder`) | `Farm & Plan` | `More` sheet | Yes (`#/build-planner`) |
| 19 | `portau_solver` | `portau-solver` | `portau_solver` | `PortauSolver` | `Tools` | `More` sheet | **NO (Omitted)** |
| 20 | `komi_solver` | `komi-solver` | `komi_solver` | `KomiSolver` | `Tools` | `More` sheet | **NO (Omitted)** |
| 21 | `imports` | `imports` | — | `Imports` | `System` | `More` sheet | Yes (`#/imports`) |
| 22 | `settings` | `settings` | — | `Settings` | `System` | `More` sheet | Yes (`#/settings`) |
| 23 | `diagnostics` | `diagnostics` | — | `() => <Settings initialTab="troubleshooting" />` (`App.tsx:52`) | Hidden (`hiddenInNav: true`, `routes.ts:45`) | Direct hash `#/diagnostics` or collapsed `<details>` in `Settings.tsx:178-181` | **NO (Omitted)** |
| 24 | `search_detail` *(modal `PageKey`)* | `dashboard` *(fallback slug)* | — | `Dashboard` base + `SearchDetailPanel` overlay | Opened via `#search-detail?kind=&id=` | Opened via `#search-detail?kind=&id=` | Separate desktop check only |

*(Count check of the 10 non-canonical `SLUG_TO_PAGE` aliases in `src/app/routeHash.ts:32-65`: `world_state`, `prerequisites`, `account_profile`, `starchart`, `requirements`, `relic_planner`, `relics`, `build_planner`, `portau_solver`, `komi_solver` = **10** exact.)*

### 1.3 Non-Page Hash Overlays & Parameterized Links

1. **Codex Dossier Modal Overlay (`#search-detail?kind=<item|mod|arcane>&id=<encodedId>`):**
   - Parsed by `parseSearchDetailHash` (`src/domain/search/searchDetailHash.ts:21-29`) and managed as a nested history stack by `useSearchDetailState` (`src/app/App.tsx:100-175`).
   - Because `#search-detail?...` omits the `#/` prefix, `parseRouteHash` (`src/app/routeHash.ts:103`) returns `null`, allowing `SearchDetailPanel` (`role="dialog"`, `aria-labelledby="search-detail-title"`, `App.tsx:222-298`) to mount over whichever workspace page is currently active without resetting underlying route state.
2. **Shared Weapon Build Links (`#/build-planner?b=<payload>`):**
   - Parsed via `parseRouteHash(hash)?.params.get("b")` in `src/pages/tools/modBuilderShare.ts:140` (`buildRouteHref("build_planner", { b })`). Hydrates weapon, attack mode, mod slots, ranks, polarities, arcane, progenitor bonus, and custom Riven state on arrival.

### 1.4 Verified Gaps in `scripts/e2e/smoke.mjs`

1. **4 Missing Canonical Routes:** `fullRouteMatrix` (`scripts/e2e/smoke.mjs:501-520`) tests 18 hashes, omitting `#/intrinsics`, `#/portau-solver`, `#/komi-solver`, and `#/diagnostics`.
2. **No Touch Emulation on Mobile Context:** `mobileCtx` (`scripts/e2e/smoke.mjs:1032`) calls `browser.newContext({ viewport: { width: 390, height: 844 } })` without `hasTouch: true` or `isMobile: true`, testing narrow desktop pointer dispatch instead of genuine mobile touch interaction.
3. **4 Direct Mobile Bottom-Bar Tabs Untested:** `mobile.load_and_topbar` (`scripts/e2e/smoke.mjs:1042-1044`) asserts visibility of `Today`, `Arsenal`, `Farm`, `Star Chart`, and `More`, and `navigateMobile` (`lines 256-265`) opens `More` for 3 routes, but **zero** checks tap the `Today`, `Arsenal`, `Farm`, or `Star Chart` bottom-bar buttons to verify navigation and `aria-current="page"` state.
4. **Single Browser Engine:** `scripts/e2e/smoke.mjs:7,165-182` launches `chromium` only; WebKit (`27.2`) and Firefox (`162.0.1`) have zero automated E2E coverage at baseline.

---

## Section 2 — Media & Image Audit Correction

### 2.1 Correcting the Erroneous "Only 5 Surfaces" Claim

A prior audit claimed images existed on *"only 5 surfaces"* while listing six names without defining the unit of measurement. At commit `f277f0b6`, the exact code-verified inventory by technical mechanism is:

1. **Direct `<CatalogThumb>` Consumer Files (`src/components/media/CatalogThumb.tsx:83`):** Exactly **5** `.tsx` files import and render `<CatalogThumb>`:
   - `src/pages/Arcanes.tsx:34,636,770` (card grid `size="md"` + table rows `size="xs"` via `ALL_ARCANES_BY_NAME[entry.name]?.imageName` / `wikiaThumbnail`)
   - `src/pages/Mods.tsx:39,1818,2002` (card grid `size="md"` + table rows `size="xs"` via `allEntry?.imageName` / `wikiaThumbnail` from `wfcd-mods-catalog.auto.json`)
   - `src/pages/inventory/inventoryTableSection.tsx:31,411,861` (mobile cards `size="md"` + desktop virtualized rows `size="sm"` via `rowAllE?.imageName` from `public/data/inventory-item-meta.v1.auto.json.gz`)
   - `src/pages/goals/GoalCard.tsx:5,76,101` (`<CatalogThumb>` at `99-105`; **100% broken monogram fallback** — see §2.2)
   - `src/pages/Mastery.tsx:3,164,182` (`<CatalogThumb>` at `180-186`; **100% broken monogram fallback** — see §2.2)
2. **Bespoke Entity Image Renderers (3 additional surfaces outside `CatalogThumb`):**
   - `src/pages/dashboard/CommandDeck.tsx:22-37` — local `ItemThumb` `<img>` consuming `item.imageUrl` resolved via `getEntityImageUrl` in `src/pages/dashboard/useDashboardData.ts:30,271` (renders inside the Dashboard `Mastery` deck tab).
   - `src/pages/SearchDetail.tsx:5-8,49,1215,1499-1518` — Codex Dossier hero art resolved via `getSearchEntityImageUrl` (`src/domain/search/globalSearch.ts:425`) plus **4** bundled blueprint composite templates in `src/assets/templates/` (`Blueprint.webp`, `240px-Chassis.png`, `240px-Neuroptics.png`, `240px-Systems.png`).
   - `src/pages/inventory/inventoryDetailPanel.tsx:20,157,228` — Inventory side-drawer detail art resolved via `getEntityImageUrl` (`src/utils/entityImage.ts:29`).
3. **Domain-Specific Bundled Raster & Vector Asset Pipelines (6 static asset families):**
   - **Challenges (`src/pages/Challenges.tsx:86-97,347`):** **219** bundled PNGs in `src/assets/challenges/*.png` matched by icon basename.
   - **Syndicates (`src/components/syndicates/syndicateData.ts:8-15`, `SyndicatesGrid.tsx:129,349`):** **21** bundled sigil PNGs in `src/assets/syndicates/*.png` (22 directory entries including `.gitkeep`), covering 21 of the 23 `CANONICAL_SYNDICATES`; the 2 Tau syndicates (`Fornax Alliance` and `Cleaving Glaive`, `syndicateData.ts:68-71`) omit `iconFile` and render blank `h-11 w-11` boxes (`SyndicatesGrid.tsx:349`).
   - **Star Chart (`src/pages/starChart/starChartMapData.ts:64-95`, `StarChartMap.tsx`):** **22** files in `public/planets/` (**19** `.webp` planet/region renders + **3** Tau `.svg` vector bodies: `Fornax.svg`, `Perita.svg`, `Natahgasa.svg`) mapped across 29 planet/region IDs.
   - **Mod & Slot Polarities (`src/assets/polarities/*.svg`):** **8** SVGs (`Madurai_Pol.svg`, `Naramon_Pol.svg`, `Penjaga_Pol.svg`, `Umbra_Pol.svg`, `Unairu_Pol.svg`, `Vazarin_Pol.svg`, `Zenurik_Pol.svg`, `Any_Pol.svg`) rendered in `Mods.tsx:1673,1833`, `CustomRivenModal.tsx:535,575`, `modBuilderPanels.tsx:96`, and `modBuilderExport.ts:20`.
   - **Damage & Status Icons (`src/assets/statuses/*.png`):** **30** PNG glyphs/icons rendered inline in `Mods.tsx:306,2016`, `SearchDetail.tsx:143,435`, `inventoryDetailPanel.tsx:29,91`, and `modBuilderStatsSection.tsx:396-403`.
   - **Relic Reward Rarity Icons (`src/assets/rarity/*.png`):** **3** PNGs (`IconCommon.png`, `IconUncommon.png`, `IconRare.png`) rendered in `src/pages/Relics.tsx:3-5,127`.

### 2.2 Critical Monogram Bug in `GoalCard.tsx` and `Mastery.tsx`

Both `src/pages/goals/GoalCard.tsx:76,101` (`<CatalogThumb>` at `99-105`) and `src/pages/Mastery.tsx:164,182` (`<CatalogThumb>` at `180-186`) execute the exact same broken lookup:

```ts
const record = FULL_CATALOG.recordsById[catalogId];
const raw = record?.raw as { imageName?: string; wikiaThumbnail?: string } | undefined;
```

**Verified 3-layer root cause:**
1. For `items:*` entries, `mergeItemRecord` (`src/domain/catalog/loadFullCatalog.ts:580-618`) constructs `record.raw` as `{ name, category, categories, type, rawWfcd, rawLotus, path, parent, data }` — top-level `imageName` and `wikiaThumbnail` properties are **never populated** on `record.raw`.
2. Even inside `record.raw.rawWfcd`, `scripts/generate/generateWfcdItems.ts:44-56` strips `imageName` and `wikiaThumbnail` when building `src/data/_generated/wfcd-items.byCatalogId.auto.json`, and `scripts/generate/generateRuntimeCatalogProjections.ts:140,148` strips `imageName` and `wikiaThumbnail` from `src/data/_generated/full-catalog-wfcd-lean.auto.json` (relocating item thumbnails to lazy `public/data/inventory-item-meta.v1.auto.json.gz`).
3. Inside `CatalogThumb` (`src/components/media/CatalogThumb.tsx:99-102,125`), `buildCatalogImageCandidates(undefined, undefined)` returns `[]`, `useEffect` short-circuits (`if (inView || candidates.length === 0) return;`), **zero** network or Cache API lookups run, and **100%** of rendered thumbnails on both **Goals** and **Mastery** permanently fall back to 2-letter monogram initials.

### 2.3 Complete Media Classification Across All 22 Routes + Global Overlays

| Surface / Route (`Slug`) | Classification | Current Evidence & Exact Anchor | Action Plan (`M1` / `M2`) |
|---|---|---|---|
| **1. Dashboard** (`#/dashboard`) | `partial/wrong` | `CommandDeck.tsx:22-37` (`ItemThumb`) renders item images on the `Mastery` deck tab via `useDashboardData.ts:271`, while `MissionFocus.tsx` active goal cards and `LiveActivitiesCard.tsx` reward highlights lack item thumbnails. | Preserve `CommandDeck` art; add `CatalogThumb` to active goal/reward rows where canonical item IDs exist. |
| **2. World State** (`#/world-state`) | `missing-where-helpful` | Text-only rows across Baro Ki'Teer inventory, Varzia Prime Resurgence, Darvo Daily Deals, Flash Sales, Invasions, Alerts, Nightwave rewards, and Descendia rewards (`WorldState.tsx`). | Add `CatalogThumb` via canonical `uniqueName` / catalog lookup on Trader offers, Invasion/Alert item rewards, and Descendia reward pools (`M1`). |
| **3. Goals** (`#/goals`) | `partial/wrong` | `GoalCard.tsx:76,101` (`99-105`) mounts `<CatalogThumb>`, but `record?.raw?.imageName` is always `undefined` → **100% monogram fallback**; `GoalsModal.tsx` / `GoalsTreeView.tsx` crafting nodes have no thumbnails. | Fix `GoalCard.tsx` via shared `resolveCatalogThumbProps(catalogId)` (`inventory-item-meta` + mod/arcane catalogs) in `M1`; add thumbnails to goal picker & crafting tree root/components. |
| **4. Mastery** (`#/mastery`) | `partial/wrong` | `Mastery.tsx:164,182` (`180-186`) mounts `<CatalogThumb>`, but `record?.raw?.imageName` is always `undefined` → **100% monogram fallback** across every Warframe/Weapon/Companion card. | Fix `Mastery.tsx` via `ensureInventoryItemMeta()` + `resolveCatalogThumbProps(item.catalogId)` in `M1`. |
| **5. Prerequisites** (`#/prereqs`) | `deliberately-unnecessary` | Structured quest/junction/system dependency checklist (`Prerequisites.tsx`) uses status/category badges; item art would add visual noise without aiding unlock comparison. | Keep clean badge hierarchy; no decorative filler art. |
| **6. Syndicates** (`#/syndicates`) | `partial/wrong` | **21** of 23 syndicates render bundled sigils (`syndicateData.ts:8-15`, `SyndicatesGrid.tsx:129,349`), but **2** Tau syndicates (`Fornax Alliance`, `Cleaving Glaive`, `syndicateData.ts:68-71`) lack `iconFile` (rendering blank boxes), and Offerings modal rows lack item/mod/arcane thumbnails. | Add crisp emblem/crest fallback for Tau syndicates and wire `<CatalogThumb>` into Syndicate Offerings rows (`M1`/`M3`). |
| **7. Intrinsics** (`#/intrinsics`) | `deliberately-unnecessary` | Rank progression matrix across 5 Railjack and 4 Duviri disciplines (`Intrinsics.tsx`, `IntrinsicsDetails.tsx`) uses clean rank pips and discipline headers. | Preserve clean numeric/pip hierarchy. |
| **8. Challenges** (`#/challenges`) | `present` | Renders **219** bundled achievement PNGs (`src/assets/challenges/*.png`, `Challenges.tsx:86-97,347`) with clean fallback frame for any unmapped icon. | Preserve and verify `naturalWidth > 0` across virtualized/filtered cards. |
| **9. Account Profile** (`#/account-profile`) | `missing-where-helpful` | Equipment, Preset Equipment, Scans, and Syndicate affiliation cards (`AccountProfile.tsx`) are text-only despite resolving canonical catalog/syndicate IDs. | Add `<CatalogThumb>` on Preset Equipment / Equipment rows and syndicate sigils on Affiliation rows (`M2`/`M3`). |
| **10. Tenno's Handbook** (`#/handbook`) | `deliberately-unnecessary` | Long-form searchable reference documentation (`HandbookDocsShell.tsx`) with structured callouts, tables, and cross-links. | Preserve fast, distraction-free typography and layout stability. |
| **11. Inventory** (`#/inventory`) | `present` | Virtualized desktop table (`inventoryTableSection.tsx:861`), mobile cards (`line 411`), and detail drawer (`inventoryDetailPanel.tsx:157,228` + status PNGs `line 29`) resolve `imageName` from `inventory-item-meta.v1.auto.json.gz`. | Preserve; verify blueprint composite/fallback parity and recycled virtualized row transitions. |
| **12. Mods** (`#/mods`) | `present` | Card grid (`Mods.tsx:1818`) and table (`line 2002`) render `<CatalogThumb>` via `wfcd-mods-catalog.auto.json`, **8** polarity SVGs (`lines 1673,1833`), and **30** status PNGs (`lines 306,2016`). | Preserve and verify across Riven modal (`CustomRivenModal.tsx:535,575`) and light/dark themes. |
| **13. Arcanes** (`#/arcanes`) | `present` | Card grid (`Arcanes.tsx:636`) and table (`line 770`) render `<CatalogThumb>` via `ALL_ARCANES_BY_NAME` (`wfcd-arcanes.auto.json`). | Preserve and verify decode/cache behavior. |
| **14. Star Chart** (`#/star-chart`) | `partial/wrong` | Map renders **22** planet/region assets (`19` `.webp` + `3` Tau `.svg` in `public/planets/`, `starChartMapData.ts:64-95`), while node drop inspector item rows (`StarChartMap.tsx`) have no item thumbnails and `tauVisuals` (`line 1300`) suppresses Tau node labels. | Preserve planet art, restore Tau node labels, and add `<CatalogThumb>` to node drop inspector rows. |
| **15. Farming** (`#/farming`) | `missing-where-helpful` | Targeted and Overlap requirement cards (`Requirements.tsx`) list dozens of components/resources/blueprints as text-only rows without item thumbnails. | Add `<CatalogThumb>` on Targeted requirement headers and Overlap reward chips (`M1`/`M3`). |
| **16. Relic Planner** (`#/relic-planner`) | `partial/wrong` | Renders **3** reward rarity PNGs (`Relics.tsx:3-5,127`), while Prime target cards and relic reward rows lack item/relic `<CatalogThumb>` icons. | Add `<CatalogThumb>` for relic projections and Prime reward items (`M1`/`M3`). |
| **17. Build Planner** (`#/build-planner`) | `partial/wrong` | Renders **8** polarity SVGs (`modBuilderPanels.tsx:96`, `modBuilderExport.ts:20`) and **30** damage/status PNGs (`modBuilderStatsSection.tsx:396-403`), while the selected Weapon header, Arcane slot, and Mod picker cards lack item/mod/arcane `<CatalogThumb>` art. | Add `<CatalogThumb>` to weapon selector/header, mod picker rows, and arcane selector (`M3`). |
| **18. Portau Solver** (`#/portau-solver`) | `deliberately-unnecessary` | Custom CSS/SVG card suit, rank, and board-slot visualization (`PortauSolver.tsx`) tailored directly to Portau rules. | Keep vector/card rendering; fix typography (`>=11px`) and keyboard playability (`M3`). |
| **19. Komi Solver** (`#/komi-solver`) | `deliberately-unnecessary` | Crisp interactive SVG `5×5` / `9×9` Go-style board and stone rendering (`KomiSolver.tsx`). | Keep SVG board; fix landmark/touch-target ergonomics (`M3`). |
| **20. Import / Export** (`#/imports`) | `deliberately-unnecessary` | File/JSON import, AlecaFrame reconciliation, Progress Pack backup, and cloud sync controls (`Imports.tsx`). | Keep clean form/status UI. |
| **21. Settings** (`#/settings`) | `deliberately-unnecessary` | Theme, timezone, spoiler, and event-visibility preferences (`Settings.tsx`). | Keep clean control hierarchy. |
| **22. Diagnostics** (`#/diagnostics`) | `deliberately-unnecessary` | Engineering/catalog/snapshot diagnostic tables (`Diagnostics.tsx` / `Settings.tsx` Troubleshooting). | Keep dense tabular presentation. |
| **Overlay A: Codex Dossier** (`#search-detail`) | `present` | Renders entity art via `getSearchEntityImageUrl` (`SearchDetail.tsx:1215,1499-1518`), **4** blueprint composite templates (`lines 5-8`), and inline status PNGs (`lines 143,435`). | Preserve; add `<CatalogThumb>` to Crafting Tree / Used-In item links where helpful. |
| **Overlay B: Global Search Dropdown** (`Topbar.tsx`) | `missing-where-helpful` | Brand logo renders `favicon-rounded-512x512.png` (`Topbar.tsx:385`), while global search autocomplete rows omit `<CatalogThumb>` thumbnails despite `getSearchEntityImageUrl` availability. | Add `<CatalogThumb size="xs">` to global search result rows (`M2`). |
| **Overlay C: Notification Bell** (`#world-events-popover`) | `deliberately-unnecessary` | Compact live urgency/countdown popover (`NotificationBell.tsx`) uses concise SVG badges to stay fast and scannable on mobile/desktop. | Keep compact icon/badge presentation. |

---

## Section 3 — Historical vs Current Ledger Reconciliation

### 3.1 ESLint Baseline Reconciliation (`0` Errors vs Historical `835` Errors)

- **Historical Claim:** `docs/account-api-acceptance.md:45` (often cited in older notes as `docs/account-acceptance.md`) and `docs/account-lint-baseline.md:1-52` recorded **`835` errors and `13` warnings** (compared against an older `885` errors / `19` warnings base, including deleted `backups/pages/*.tsx` files and legacy `@typescript-eslint/no-explicit-any` hits across `src/catalog/items/*`).
- **Verified Ground Truth on `f277f0b6`:** Running `npm run lint` (`eslint .`) on clean commit `f277f0b6a2c2b42d4821ab76ac6c581103292abf` produces **`0` errors and `0` warnings**. Subsequent cleanup commits between the historical account checkpoint and `f277f0b6` eliminated all 835 lint errors and removed `backups/`.
- **Enforced Gate Going Forward:** Zero tolerance (`eslint . --max-warnings=0` must stay at `0` errors / `0` warnings on every commit). Historical files in `docs/account-*` remain preserved as archival evidence of earlier PR reviews and are superseded by `data/product-tracker/`.

### 3.2 Acquisition Ledgers & Runtime `defectRegistry.ts` Reconciliation

Four separate files in `f277f0b6` report different counts because they were generated at different pipeline checkpoints or inspect different data layers:

| Source File | Scope / Denominator | Routes & Recipes | Verified / Supported | Unknown / Unresolved / Quarantined | Verified Status at `f277f0b6` |
|---|---|---|---|---|---|
| `docs/archive/ACQUISITION_OVERHAUL_WORK_STATUS.md:13-15` | `24,555` catalog identities | `51,987`–`52,136` routes; `1,890` recipes | `1,251` verified (`330` acq + `921` non-item); `62/66` Warframes | Claimed `Koumei`, `Sirius & Orion`, `Temple`, `Uriel` still open | **Archival / Stale** — predates `2026-12-19` Warframe certifications and route cleanup. |
| `scripts/data/acquisition-overhaul/progress-metrics.v1.json:1-45` | `24,555` catalog identities | **`52,959`** routes; **`1,889`** recipes | **`1,465`** certified (`544` acq + `921` non-item); `3` `blocked` | `3,513` unknown-chance (`185` unpublished); `22,085` unknown-availability; `12,685` unrecorded-qty | **Stale vs `public/data/acquisition-routes.v2.auto.json.gz`** — fails `scripts/reportAcquisitionProgress.ts` `--check` because routes were subsequently pruned/deduplicated to `52,777` without re-running `reportAcquisitionProgress.ts`. |
| `scripts/data/acquisition-overhaul/candidate-summary.v1.json` + `farming-obtainability-audit.v1.auto.json` + `warframe-blueprint-review-queue.v1.json` | `24,555` identities; **`6,866`** displayable inventory (`5,759` gameplay denominator excl. `951` internal, `115` unavailable, `41` inherent) | **`52,777`** routes; **`1,881`** recipes | **`4,843`** supported (`1,893` direct, `1,687` alternative, `651` event/rotation, `612` craftable) + `575` vaulted-relic + **`66/66`** Warframes certified (**Koumei**, **Sirius & Orion**, **Temple**, **Uriel** all 100% certified in `item-certifications.v1.json`) | **`338/338`** `unknown` items 100% accounted for in `remaining-item-dispositions.v1.json` (`0` unreviewed, `0` missing-BP, `0` missing-ingredient); **`532`** quarantined routes (`418` duplicate-alias, `74` invalid-source, `25` uncorroborated-secondary, `15` retired-replaced) | **Current Authoritative Acquisition Snapshot** — validated by `scripts/auditFullAcquisitionValidation.ts`. *(Note: the 3 `excludeFromMarket: true` raid resource blueprints — `ControlModule`, `Gallium`, `Morphics` — are dispositioned in `remaining-item-dispositions.v1.json:2062-2085` and should be classified as `retired`/`currently-inaccessible` rather than `unknown`/`blocked` in `M2`.)* |
| `src/domain/logic/defectRegistry.ts:70-148` | `FULL_CATALOG.displayableInventoryItemIds` + `src/data/_generated/wfcd-acquisition.unresolved.json` | Ignores `PRODUCTION_CRAFTING_RECIPES` and V2 dispositions | Checks `getAcquisitionByCatalogId(id)` only | Emits false-positive `missing-acquisition` warnings on craftable items (`612`), internal records (`951`), inherent items (`41`), and dispositioned items (`338`), plus obsolete WFCD vendor strings from `wfcd-acquisition.unresolved.json` | **Structurally Obsolete** — must be rewired in `M2` to consume the V2 normalized route/recipe/disposition model and retire `wfcd-acquisition.unresolved.json` dependence. |

### 3.3 Account API 368-Path Drift & Meaningful Excluded Paths

`docs/account-api-functional-coverage.md` and `scripts/validateAccountAcceptance.mjs:14` pin **368** observed paths (`114` `Integrated`, `30` `Metadata only`, `119` `Intentionally excluded`, `105` `Structural`). Code audit at `f277f0b6` uncovered **5 documentation-vs-code discrepancies** plus **7 player-meaningful paths** inside `Intentionally excluded`:

#### Five Documented Discrepancies (`docs/account-api-functional-coverage.md` vs Runtime Code)
1. **`$.Results[].Missions[].Tier` (`Metadata only` in doc vs actively applied in code):** Doc claims `Tier` is retained as metadata without applying an unverified mode, whereas `src/utils/profileImport.ts:473-478,663-668` actively maps `Tier >= 1` onto `completedSteelPathNodeIds` (and Normal `completedNodeIds`).
2. **`$.Results[].LoadOutInventory.LongGuns[].Polarity[].{Slot,Value}` (`Integrated` in doc vs zero UI/planner consumers):** Parsed in `src/domain/account/equippedObservations.ts:23-35,56` and saved in `ProgressPackSchemaV2`, but **zero** files in `src/pages/tools/*` (`ModBuilder`) or `src/pages/AccountProfile.tsx` ever read `slotPolarities`.
3. **`$.Results[].UnlockedOperator`, `$.Results[].UnlockedAlignment`, and `$.Results[].PlayerSkills.LPP_DRIFTER` (`Metadata only` in doc vs active prerequisite & UI consumers):** Actively consumed in `src/domain/logic/syndicatePrereqs.ts:76-77,123` to auto-complete `PR.SECOND_DREAM`, `PR.WAR_WITHIN`, and `PR.DUVIRI_PARADOX`, and rendered as badges/pools in `src/pages/AccountProfile.tsx:161,189,220-237,465-471`.
4. **`DailyAffiliationKahl`, `DailyAffiliationNecraloid`, `DailyAffiliationLibrary`, `DailyAffiliationPvp`, and Tau Daily Allowances (`Metadata only` / `Integrated` mismatch + wrong Kahl cap):**
   - `src/domain/account/dailyAllowances.ts:11-16,43-45` applies the `16_000 + 500 * rank` daily standing cap to `DailyAffiliationKahl` (**factually wrong**: Kahl's Garrison uses weekly Stock, not MR-scaled daily standing) and `DailyAffiliationNecraloid` (despite both being marked `Metadata only` in docs).
   - Meanwhile, `DailyAffiliationLibrary` (Cephalon Simaris) and `DailyAffiliationPvp` (Conclave) are omitted from `dailyAllowances.ts` despite both using Warframe's standard `16,000 + 500 × MR` daily standing cap (`AccountProfile.tsx:148-153` dumps them into unmapped raw numbers).
   - Conversely, `DailyAffiliationGlaive` and `DailyAffiliationTaufornax` are classified `Integrated` in docs while `dailyAllowances.ts:44` hardcodes `cap = null`.
5. **Missing `SkillTree` & `EvolutionProgress` (Incarnon Evolution State):** Absent from the single-account 368-path sample in `docs/account-api-coverage.md` and explicitly skipped during AlecaFrame import at `src/utils/alecaFrameImport.ts:125`, preventing Build Planner from pre-selecting unlocked Incarnon perks (`M2` upgrade).

#### Partition of the 119 `Intentionally excluded` Paths (`7` Meaningful Upgrades Identified)
- **`106` Genuinely Cosmetic / Appearance Paths (Keep Excluded):** `90` packed ARGB color-channel integers (`attcol`, `pricol`, `syancol`, `cloth`, `eyecol`, `facial`, `sigcol`), `6` cosmetic skin arrays (`Configs[].Skins[]`, `OperatorLoadOuts[].Skins[]`, `WeaponSkins[].ItemType`), `9` appearance/holster preset flags (`Favorite`, `PresetIcon`, `*.cus`, `*.hide`), and `1` `GuildEmblem` boolean.
- **`6` Internal / Transport Paths (Keep Excluded from Progression):** `4` `UpgradeVer` schema counters, `1` `MigratedToConsole` legacy flag, and `1` `$.XpCacheExpiryDate.$date.$numberLong` (usable optionally as an approximate capture-freshness timestamp when `importedAt` is compared).
- **`7` Meaningful Gameplay Paths Scheduled for `M2` Upgrade:**
  1. `$.Results[].LoadOutInventory.LongGuns[].Features`
  2. `$.Results[].LoadOutInventory.Pistols[].Features`
  3. `$.Results[].LoadOutInventory.Suits[].Features` — Installed upgrade bitmask (Orokin Catalyst/Reactor, Exilus Adapter, Arcane Adapter) for Build Planner capacity pre-fill and `AccountProfile` equipment cards.
  4. `$.Results[].LoadOutInventory.Suits[].InfestationDate.$date.$numberLong` — Helminth Cyst infection timestamp (7-day maturity countdown for Helminth Charger breeding or curing).
  5. `$.Results[].LoadOutPreset.h.ItemId.$oid` — Equipped Heavy Weapon (Archgun Deployer) join key against `SpaceGuns`.
  6. `$.Results[].LoadOutPreset.h.mod` — Active Heavy Weapon Mod Config (`A`/`B`/`C`).
  7. `$.Results[].LoadOutPreset.n` — Player's custom Loadout Preset name header on `AccountProfile.tsx`.

### 3.4 Production Bundle Size & Build Input Baseline (`f277f0b6`)

Verified Vite production build profile (`vite.config.ts:28-49`, `npm run build` output on `f277f0b6`):

| Chunk / Artifact | Uncompressed Size Baseline | Root Cause & `M2` Optimization Target |
|---|---:|---|
| `loadFullCatalog-*.js` | **~19.2 MB** | Eagerly bundles static `_generated/*.auto.json` catalog maps (`wfcd-items.byCatalogId`, `items-lean`, `public-export-items`, `public-export-mods`, `mods-lean`, `full-catalog-wfcd-lean`) into one monolithic JS module (`src/domain/catalog/loadFullCatalog.ts:6-22`). |
| `sharedRequirementCatalog-*.js` | **~11.4 MB** | Bundles full crafting/requirement/source indices directly into JS (`src/domain/logic/sharedRequirementCatalog.ts`) rather than compact typed/compressed projections. |
| `main-*.js` (Initial Entry + Benchmark Shared Graph) | **~3.2 MB** | Inflated by eager catalog/store dependencies and multi-entry Rollup chunk sharing. |
| `Diagnostics-*.js` | **~2.8 MB** | Pulls legacy `wfcd-acquisition.unresolved.json`, drop tables, and full-catalog audit helpers into a single lazy chunk (`src/pages/Diagnostics.tsx`), even though `pagePreload.ts:47` does not split its sections. |
| `benchmarks/farming-planner.html` & `benchmarks/farming-navigation-app.html` | Emitted into `dist/` | `vite.config.ts:34-37` hardcodes `farmingPlannerBenchmark` and `farmingNavigationApp` inside production `build.rollupOptions.input`, shipping internal benchmark harnesses and distorting shared chunk splits in public GitHub Pages deployments. Gate benchmark HTML inputs behind `process.env.VITE_BUILD_BENCHMARKS === "1"` in `M2`. |
