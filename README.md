# Tenno Hub

A **progression planning and reference tool for Warframe** — helping players decide what to work on next, understand what is blocking them, track their inventory and syndicates, and farm efficiently across multiple goals at once.

Warframe's progression is spread across quests, the Star Chart, junctions, Mastery Rank, syndicates, mods, challenges, Railjack, and item unlocks. Tenno Hub brings those systems into a single view so players can plan without spreadsheets or constant wiki-hopping.

**[→ Open the app](https://appl3tree.github.io/Tenno-Hub/)**

---

## Features

### Dashboard
Today's actionable checklist with reset awareness. Shows daily/weekly/Nightwave timers, configurable task lists, and reset countdowns in your local timezone.

### Inventory
Full item catalog with ownership tracking across Warframes, weapons, companions, vehicles, and resources. Each item shows its acquisition sources, crafting requirements, prerequisite quests/junctions, and drop locations. Import your live Warframe account data to sync your owned items automatically.

Open a craftable item's Dossier to **Track in Foundry** after starting a build in Warframe. Use the **In Foundry** Inventory filter to find queued copies. Goals and Farming Planner account for them without treating them as owned. After collecting them in-game, use **Claim** to move them to Owned. Neither action changes tracked ingredients or Credits.

Open **Ducats vs Plat** to compare owned Prime parts using estimated Warframe.Market prices. Set your Ducats-per-Platinum cutoff: above it, convert to Ducats; at or below it, sell for Platinum. Reserved parts stay protected, and missing or stale prices are marked for review. The cutoff is saved on this device; the view never sells or exchanges anything.

### Goals
Add items as progression goals and Tenno Hub expands them into their full dependency trees — components, blueprints, and sub-requirements — merging shared dependencies across multiple goals so you know exactly what to farm and in what order. Select multiple personal goals (including Shift-click range selection) or use **Bulk actions** to remove, activate/deactivate, update target quantities, clear completed goals, or reprioritize in batches with one-click Undo.

### Farming (Requirements)
Two-mode farming view driven by your active goals and upcoming syndicate rank-ups:
- **Targeted** — item-centric: each item you need with its acquisition sources
- **Overlap** — source-centric: each farming location with every item obtainable there, so you can batch-farm multiple goals in one run

### Syndicates
Complete standing tracker for all 22+ syndicates (primary, open-world, Nightwave, and misc). Shows days-to-max estimates, rank-up costs, offerings browsing, pledge conflict simulation, and faction relationship display. Supports negative-rank escape math for faction syndicates.

### Star Chart
Interactive SVG map and accessible Quick Jump / List views across all 6 Star Chart realms (Origin System, Proxima, Duviri, Zariman, Sanctum Anatomica / 1999, Tau) with pan/zoom, node-level completion tracking, junction prerequisites, inline ownership/mastery status, and drop panels per node. Includes a Steel Path mode toggle.

### World State
Live cycles, Void Fissures, Baro Ki'Teer / Varzia Prime Resurgence, Sorties, Archon Hunts, Descendia, Invasions, and region-aware spoiler protection, using direct public/official feeds (`api.warframestat.us` + official Digital Extremes alerts fallback).

### Account Profile
Warframe public profile API and AlecaFrame import/reconciliation dashboard for mastery, syndicate standing, inventory counts, mod/arcane rank distributions, and mission completions.

### Mods & Arcanes
Dedicated Mods and Arcanes catalog ledgers with drop locations, polarity icons, rarity colours, rank-level ownership tracking, custom Riven editor, and wiki links.

### Intrinsics & Challenges
Track Railjack and Duviri Intrinsic ranks alongside all in-game achievement challenges with progress counters and completion status.

### Build Planner (Mod Builder)
Weapon build tool with keyboard-accessible mod/arcane slot editing, polarity/Forma planning, exact finite-encounter TTK & strict-window DPS scoring, bounded multi-worker Auto Optimize with shared deadlines, versioned V2 share links (excluding personal inventory/history), and build exports (SVG + JSON snapshot).

### Mini-Games & Solvers
Includes the Komi and Portau solvers.

### Tenno's Handbook
In-app guide covering game mechanics that aren't obvious from the UI — quest order, nemesis systems (Lich/Sisters/Coda), Eidolons, Focus schools, companion breeding, syndicates, trading, and more.

### Relic Farming
Void fissure tier optimizer and void trace calculator to help plan relic runs efficiently.

### Cloud Sync & Import / Export
Optional Firebase Authentication (Email/Password & Google) with chunked Firestore cloud sync across devices, plus local Progress Pack JSON backup/restore and Warframe public profile API / AlecaFrame imports.

---

## Profile Import

The profile pop-out (top-right corner) and **Imports & Backups → Profile JSON** let you import your Warframe gameplay profile from the official public Warframe API — no Tenno Hub sign-in required.

1. Find your **Account ID** (a 24-character hex string, not your username): sign in at `https://www.warframe.com/`, open DevTools (`F12`), go to **Application → Storage → Cookies → https://www.warframe.com** (Firefox: **Storage → Cookies → https://www.warframe.com**), and copy the `gid` cookie value.
2. Enter your Account ID and platform in Tenno Hub, then open **Official profile JSON** (or use the optional **Tenno Hub Profile Sync** browser extension available as a direct `.zip` download in the app).
3. Copy/paste the JSON or upload the saved `.json`/`.html` file, review the diff, and apply.

Official profile JSON imports public gameplay data such as Mastery, equipment XP, Star Chart progress, Syndicates, and stats where provided. For full inventory, Foundry state, Rivens, Credits, and Platinum, use **AlecaFrame (`lastData.dat`)** on **Imports & Backups**.

---

## Running Locally

```bash
npm install
npm run dev
```

Starts the Vite dev server at `http://localhost:80`.

```bash
npm run build                     # production build (tsc -b && vite build) → dist/
npm run lint                      # ESLint across src/ and scripts/
npm run test                      # fast unit test suite
npm run test:optimizer-exhaustive # long-running exhaustive Build Planner oracles
npm run validate:sources          # validate curated & generated source catalog
npm run refresh:data              # refresh external Warframe datasets & regenerate snapshots
npm run verify:dist-budget        # verify dist/ size, entry preload gzip, and worker closure budgets
npm run verify:prod-no-dev-leak   # verify zero dev/QA tracker artifacts in dist/
npm run verify:tracker            # verify docs/product tracker schema & shard integrity
```

> **Production deployment:** Production publishes to GitHub Pages exclusively through the protected GitHub Actions workflow (`.github/workflows/deploy.yml`). Manual `gh-pages` deployment is intentionally removed (`docs/product/IMPLEMENTATION_PLAN.md` §11).

---

## Architecture

| Layer | Location | Purpose |
|---|---|---|
| Raw data | `external/`, `src/data/` | Upstream datasets (warframe-items, drop data) |
| Catalog / normalization | `src/catalog/`, `src/domain/catalog/` | Translate raw data into canonical acquisition and requirement models |
| Logic engines | `src/domain/logic/` | Pure-function reasoning about progression, prerequisites, goals, and farming |
| Player state & cloud | `src/store/`, `src/cloud/` | Persisted Zustand + Immer store + Firebase Auth / chunked Firestore sync |
| Workers | `src/workers/` | Bounded Web Worker pool for Build Planner Auto Optimize |
| UI | `src/pages/`, `src/components/`, `src/ui/` | Lazy-loaded React pages and `WorkspaceChrome` UI components |

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full data pipeline documentation.

---

## Data Sources

- [warframe-items](https://github.com/WFCD/warframe-items) — item catalog, stats, and components
- [warframe-drop-data](https://github.com/WFCD/warframe-drop-data) — mission and enemy drop tables
- Warframe public profile API — live player account data (read-only, no auth)

---

*Warframe and all related assets are property of Digital Extremes. Tenno Hub is a fan-made tool and is not affiliated with Digital Extremes.*
