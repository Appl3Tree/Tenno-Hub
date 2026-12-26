# Live Browser Audit Evidence — Pinned `origin/main` (`23e82def`)

**Artifact Under Test:** Clean detached worktree at `23e82def6ab5e8e79411671feca5285447d14113` built with Node `v24.24.0`, locked catalog media pack (`19,000` WebP files, `161.52 MiB`), Firebase/Drive env disabled, `dist/index.html` SHA-256 `0d1571c31f7da3e311cc699d79150281bb99213871bb4723fabfb0d3b4b7fee3`.
**Engine:** Playwright Headless Chromium `161.0.8219.4` · Fixed deterministic clock `2026-12-24T12:00:00.000Z` (plus one unmocked read-only live World State check).
**Per-Cell Receipt:** [`browser-matrix-receipt.json`](browser-matrix-receipt.json) — exact machine-readable record of all **576 / 576** unique `(profile, theme, route, width, height)` cells.
**Scope Boundary:** Disposable unsigned-in profiles only. Zero personal account data, zero Firebase/cloud writes, external requests blocked except synthetic World State fixtures (and one allowlisted read-only `GET` check).

---

## 1. Execution Matrix Summary (**576 / 576 Complete**)

| Run | Profile State | Matrix | Rendered | Console / Page / Local HTTP Errors | Horizontal Overflow (`body` / `surface`) |
|---|---|---|---:|---:|---:|
| **Beginner Complete Matrix** | Fresh MR 0 / empty storage | 24 routes (23 canonical + `#search-detail` for `Braton Prime`) × 6 viewports (`360×800`, `390×844`, `768×1024`, `1280×720`, `1920×1080`, `2560×1440`) × 2 themes (`dark`, `light`) | **288 / 288 (100%)** | **0** | **0 px** across all 288 cells |
| **Veteran Complete Matrix** | Synthetic MR 32 imported via UI (`Imports → Tenno-Hub Backup → Merge from Text`, SHA-256 `faf51508…`, 12 owned keys, 3 goals, 1 saved build, 1 custom Riven, Tau syndicates, intrinsics) | 24 routes (23 canonical + `#search-detail` for `Braton Prime`) × 6 viewports × 2 themes | **288 / 288 (100%)** | **0** | **0 px** across all 288 cells |
| **Combined Per-Cell Receipt** | Beginner + Veteran (`browser-matrix-receipt.json`) | `24 × 6 × 2 × 2` | **576 / 576 (100%)** | **0** | **0 px** (`0` dup IDs, `0` unlabeled controls) |
| **Read-Only Live World State Check** | Fresh empty storage, `dark`, mobile | `#/world-state` with live read-only `GET` | **1 / 1** (`WFCD HTTP 200`, 38 keys, `2026-12-26T18:51:37.000Z`; `Digital Extremes` returned `SyntaxError` on direct read / fallback handled cleanly) | **0** | **0 px** |
| **Interactive Behavioral Probes** | Fresh empty storage, `1280×720`, `dark` | 5 targeted control checks (`Imports`, `KomiSolver`, `BuildPlanner`, `StarChart`, `CatalogSearchPalette`) | **5 / 5** | **0** | N/A |

---

## 2. Live-Confirmed High-Impact Defects

### LIVE-01 (P1 · Performance / Responsive) — Collection Virtualization Completely Breaks at Tablet `768×1024`
- **Root Cause Verified (`src/app/layout/Shell.tsx:28-40`):** `Shell` enables bounded viewport scrolling (`lg:h-full lg:min-h-0 lg:overflow-hidden`) at `lg:` (**1024px**), while `Inventory`, `Mods`, and `Arcanes` switch from paged mobile cards to their desktop virtualized tables at `md:` (**768px**). Between `768px` and `1023px`, the scrollport container expands vertically to fit the entire dataset, defeating virtualization completely.
- **Measured Live Interactive Control Counts (reproduced identically in both Beginner & Veteran, Dark & Light in `browser-matrix-receipt.json`):**

| Route | `360×800` (Mobile Cards) | `768×1024` (Tablet — **Broken**) | `1280×720` (Desktop Virtualized) | `2560×1440` (Wide Virtualized) |
|---|---:|---:|---:|---:|
| **`#/inventory`** | 102 | **34,238** | 194 | 274 |
| **`#/mods`** | 139 | **9,760** | 156 | 234 |
| **`#/arcanes`** | 256 | **733** *(light)* / 217 *(dark)* | 106 | 154 |

- **Observed Teardown Cascade:** When navigating directly from `#/inventory` at `768×1024` (34,238 mounted DOM controls) to `#/mods`, route teardown/mount spiked to **8,264 ms** (and timed out at 8,500 ms on an earlier 8.5s-capped run). Resetting the viewport to `360×800` before navigating reduced `#/mods` navigation to **253–376 ms**, confirming the tablet DOM explosion as the direct stall cause.

### LIVE-02 (P1 · WCAG 2.2 AA 4.1.2) — Komi Board Violates ARIA Grid Required Owned Elements
- **Live DOM Probe (`#/komi-solver`):** `role="grid"` contains **81 direct `<button>` children**, **`0` `[role="row"]`**, and **`0` `[role="gridcell"]`**.
- **Positive Verification:** Clicking an intersection plays a move and enables `Undo` (`undoEnabledAfterPlay: true`).

### LIVE-03 (P2 · WCAG 2.2 AA 2.5.8 Target Size `< 24×24 CSS px`)
Observed interactive controls below the 24×24 CSS px minimum target size (not qualifying as inline prose links):
- **`Mods` & `Arcanes` external Wiki icon links** (`Abating Link wiki`, `Akimbo Slip Shot wiki`, etc.): **12×12 px**.
- **`InfoHint` help triggers** (`World State`, `Mastery`, `Syndicates`, `Farming`, `Relic Planner`, `Settings`): **20×20 px**.
- **`Portau Solver` 13-slot board rank buttons at `360×800`**: **23×68 px** (`width = 23 px < 24 px`).
- **`Dashboard` compact action chips**: `Plan →` (**34×17 px**), `Mark Done` (**74×23 px**), `Daily Reset` (**90×20 px**).
- **Native checkboxes without expanded hit area** (`Inventory`, `Mastery`, `Prerequisites`, `Star Chart`): **13×13 px** to **16×16 px**.

### LIVE-04 (P2 · UX / Responsive) — Duplicate Source Selector Stacked on `#/imports` Desktop
- **Live Probe (`#/imports` at `1280×720`):** `sourceSelectorButtonCount = 5` (4 `[role="tab"]` source cards plus the redundant `WorkspaceSegmented` source bar rendered simultaneously above them).

---

## 3. Verified Healthy Behaviors (Do Not Regress)

- **Zero runtime errors across all 576 cells:** `0` `pageerror`, `0` `console.error`, `0` local HTTP 4xx/5xx, `0` duplicate element `id`s, `0` unlabeled interactive controls.
- **Zero horizontal overflow across all 576 cells:** `bodyOverflow = 0` and `surfaceOverflow = 0` across every route from `360×800` through `2560×1440` in both Dark and Light themes and both Beginner and Veteran states.
- **Direct `#search-detail` Dossier cold load (24/24 cells):** Loads `Braton Prime` (`#search-detail?kind=item&id=/Lotus/Weapons/Tenno/Rifle/BratonPrime`) in **91–112 ms** across both profiles, both themes, and all 6 viewports with `0px` overflow. *(Canonical hash expects raw `/Lotus/...` path; `items:/Lotus/...` renders `"Dossier not found"`.)*
- **Star Chart PR #508 Activities & Modes directory:** Renders cleanly on click (`modesDirectoryRendered: true`).
- **Global Search shortcut (`Ctrl+K`):** Opens and focuses the search `<input>` (`ctrlKFocusedInput: true`) and dismisses on `Escape`.

---

## 4. Remaining Unverified Browser Obligations (Carry Forward to Wave QA)

- **Cross-engine:** Firefox and WebKit (Playwright Chromium only was run in this audit).
- **Physical hardware & AT:** Real iOS Safari, Android Chrome, NVDA/Narrator, VoiceOver, true 200%/400% browser zoom (`320 CSS px` reflow), `forced-colors` mode.
- **Composited contrast scan:** Automated composited pixel contrast across gradients/overlays (`miniGames.css`, `WorldState.tsx`, `resetTrackerCalendar.tsx`, `GroupedSourceList.tsx`) in Light & Dark themes.
- **Authenticated Cloud / Drive / Extension:** Live Firebase Auth multi-device conflict UI, Google Drive OAuth, and Profile Sync extension `v1.1.0` consent/sync lifecycle require dedicated synthetic staging/emulators.
- **Scale Stress Test:** Populated veteran fixture imported 12 owned keys + 3 goals + 1 build + 1 Riven via UI; a 2,000+ owned-item / 100+ goal stress fixture remains to be benchmarked under 4× CPU / Slow 4G throttling.
