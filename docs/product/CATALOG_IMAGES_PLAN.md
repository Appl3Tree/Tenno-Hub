# Complete Catalog Artwork — Implementation & Verification Plan

Governing specification: `docs/product/CATALOG_IMAGES_MASTER_PROMPT.md`
Baseline `origin/main` SHA: `0552192621f053bcdec10bbf5691245371027041`
Baseline deployed GitHub Pages build ID: `ad15602a` (`ad15602ada61eb7853f8fe18b9ae2cb6c5f1db19`)
Pinned upstream data revisions at baseline:
- `WFCD/warframe-items`: `a4ee6215fd471469ecf33df14d62a720bea37d61` (`2026-12-22T15:56:31.525Z`)
- `calamity-inc/warframe-public-export-plus`: `8ca032d0c3379476c8623d7361ad057a569d0ecc` (`2026-12-22T15:56:34.529Z`)
- `WFCD/warframe-drop-data`: `6e95fef8c4aa2f083688d0e3aefa3ea1ffd7b264`
- `WFCD/warframe-patchlogs`: `1891f661d65adba61d5f8bf9d15bdc2bec0ce183`
- `IhToN/warframe-item-data`: `f93ac0a5a94e58a153d625d1cb013a7318ce1a1e`

---

## 1. Proved Baseline Root Causes

Reproduced on both live GitHub Pages (`ad15602a`) and local production build (`0552192621f`) with deterministic captures:

1. **Direct `ALL_BY_UNIQUE[r.path]?.imageName` bypass in Inventory (`src/pages/inventory/inventoryTableSection.tsx:468,931`):**
   - Desktop and mobile rows pass only `rowAllE?.imageName` from WFCD `All.json`. Recipes originating from `ExportRecipes.json` (`HundredCipherBlueprint`, `100x` & `10x` Squad Restore blueprints, Dojo/Syndicate recipes) have no standalone `All.json` record, leaving `imageName === undefined` and rendering 2-character monograms (`"10"`). Opening the item in `#search-detail` resolves `resultItemType` in `globalSearch.ts:360`, so closing the dossier leaves `"10"` in Inventory.
2. **Generic `blueprint.png` overwriting product/part identity (`src/domain/catalog/useCatalogItemMedia.ts:201-265`, `Components.json`):**
   - `1,357` rows in `Components.json` carry `imageName: "blueprint.png"`. Because `metaById` indexes standalone `Components` rows directly, `Brysko Blueprint`, `Dabormu Blueprint`, `Ash Blueprint`, and `Ash Prime Blueprint` all resolve to bare `blueprint.png` with zero product illustration, while `DossierCatalogThumb` (`src/pages/SearchDetail.tsx:696-739`) double-stamps `blueprint.png` over `Blueprint.webp`, and `Blueprint.webp` (`150×124`) clips its embedded `"BLUEPRINT"` corner text under `object-cover`.
3. **Component Blueprints vs Crafted Parts conflation:**
   - Component blueprints (`Ash Prime Chassis Blueprint`, `Sent Brysko Shotgun Barrel Blueprint`) either fall back to monograms (`"AS"`, `"SE"`) or render bare component icons without blueprint backing, making recipes indistinguishable from crafted parts.
4. **Dead Enemy filenames & broken Relic era fallbacks:**
   - All `638` rows in WFCD `Enemy.json` have fabricated slug `imageName`s (`002-er.png`, `alad-v.png`) absent from `WFCD/warframe-items/data/img/` and `wikiaThumbnail: undefined`.
   - `RELIC_ERA_FALLBACK_IMAGES` in `useCatalogItemMedia.ts:24-30` references nonexistent `lith-intact.png`..`requiem-intact.png` instead of actual `RelicLithA..D.png`..`RelicImmortalA..D.png`, and ignores refinement state (`Intact` / `Exceptional` / `Flawless` / `Radiant`).
5. **Four competing image pipelines, artificial idle delays & fragile third-party probing:**
   - `useCatalogItemMedia.ts:421-432` delays metadata loading by `450 ms + requestIdleCallback(1500 ms)` (`CatalogSearchPalette.tsx:70` adds another `200 ms`).
   - `CatalogThumb.tsx:58-115` probes `cdn.warframestat.us` → mutable `raw.githubusercontent.com/.../master/...` → `wiki.warframe.com`, stores blobs in `tenno-hub-catalog-img-v1`, and revokes `blob:` URLs above 600 entries even while mounted.
   - `Arcanes.tsx:740,874` indexes by display name (`ALL_ARCANES_BY_NAME`), risking collisions on duplicate Arcane names (`Arcane Fury`, `Arcane Steadfast`).
   - Major catalog surfaces (`WorldState`, `Descendia`, `BuildPlanner`/`ModBuilder`, `NotificationBell`, `Dashboard` rotations/focus, `Goals` picker/Requirements/Combined/TreeModal, `RelicFarming`/`VoidTraceCalc`/`RelicRewardName`, `AccountProfile` Equipment/Enemies/Scans/Abilities/Honoria, `AcquisitionCraftingMethods`/`AcquisitionRouteList`/`VoidSurplusRewards`/`GroupedSourceList`, `InventoryDetailPanel` components/abilities/uses, `StarChartMap` junction rewards) render zero thumbnails.

---

## 2. Rights, Attribution & Delivery Architecture Decision

### Source Rights & Attribution
- All game icons, portraits, mod illustrations, glyphs, sigils, and schematic treatments are official Warframe game assets copyright **Digital Extremes Ltd.**, used non-commercially under the [Warframe Content Policy](https://www.warframe.com/contentpolicy) and [Terms of Use](https://www.warframe.com/terms) (with existing unofficial fan-tool attribution preserved in app chrome/docs).
- Community index datasets (`WFCD/warframe-items` MIT, `calamity-inc/warframe-public-export-plus`, Warframe Wiki CC BY-SA / fair-use official game renders) are pinned by immutable commit SHA; software licenses are tracked separately from Digital Extremes artwork ownership. Zero third-party fan art is used.

### Measured Delivery Comparison (Evaluated on All `12,765` Unique WFCD Blobs + `~2,100` Public Export Supplement Icons)

| Option | Measured Footprint | Runtime Third-Party Requests | Verdict |
|---|---:|---:|---|
| **A. Dedicated Same-Origin Content-Hashed WebP (`128px` 2× Thumb + Selected `288px` Detail Hero)** | Baseline `dist`: `114 MB`<br>`~14,800` unique `128×128` trimmed alpha-WebP thumbs (`~4.6 KB` avg): **`~68 MB`**<br>High-detail `288×288` WebP renditions for Portraits/Weapons/Mods/Scenes (`~3,800` assets × `~14 KB`): **`~53 MB`**<br>Compact gzipped runtime manifest (`catalog-media.v1.auto.json.gz`): **`~240 KB`**<br>**Total published `dist`: `~235 MB` (`23%` of GitHub Pages `1,024 MB` limit; `~789 MB` headroom)** | **`0`** in normal browsing | **SELECTED** |
| **B. Single Shared `320×320` WebP Only** | `114 MB + ~255 MB = ~369 MB` (`~17.6 KB`/card → `3.8×` heavier first-viewport transfer on 4× mobile) | `0` | Rejected (unnecessary mobile transfer cost for `24–48px` thumbs) |
| **C. Live External Multi-CDN (`cdn.warframestat.us` / GitHub `master` / Wiki)** | `114 MB` | Every uncached thumbnail hits 1–3 external hosts; fails under firewall/CDN resets (`ERR_CONNECTION_RESET` reproduced), leaks browsing activity to third-party origins | Rejected |

### Durable Artifact Persistence Without Git History Bloat
- Raw upstream images are **not** committed to Git.
- `scripts/syncCatalogMediaAssets.ts` deterministically fetches, `sharp`-validates, alpha-trims (with family-appropriate safe padding), and encodes content-addressed WebP files (`media/v1/<sha256-16>.webp` and `media/v1/<sha256-16>@2x.webp`), packing them into a deterministic tar.gz archive (`catalog-media-pack-<packSha256>.tar.gz`) published as an immutable asset on the repository's `catalog-media-pack-v1` GitHub Release and locked by `scripts/data/catalog-media/pack-lock.v1.json` (committed in Git alongside `scripts/data/catalog-media/provenance-ledger.v1.json.gz` and `public/data/catalog-media.v1.auto.json.gz`).
- `npm run media:restore` (wired into `prebuild`, `e2e-smoke.yml`, `deploy.yml`, and `refresh-warframe-data.yml`) verifies/restores `public/media/v1/` from local cache or the pinned GitHub Release asset by exact SHA-256 before `vite build`. Previous release pack assets are retained on `catalog-media-pack-v1` so any prior commit rolls back code + data + exact images together.

---

## 3. Unified Media Contract & Composition Rules

Single runtime module `src/domain/catalog/catalogMedia.ts` + unified `<CatalogThumb>` / `<CatalogHeroArt>` components:
- **Zero artificial idle delay:** Compact manifest `public/data/catalog-media.v1.auto.json.gz` (`~240 KB`) starts loading immediately on app boot / route entry (with synchronous fallback for static bundled templates, polarities, rarities, syndicates, planets, challenges, and currencies).
- **Exact Identity Resolution Order:**
  1. Canonical ID (`items:...`, `mods:...`, `rivens:...`, `modsets:...`, `data:relic/...`, `currency:...`, `syndicate_...`, `quest_...`, `node:...`, `planet:...`, `challenge:...`, `ability:...`, `scan:...`) normalized via `getCanonicalCatalogId` & StoreItem rules.
  2. Exact Lotus path (`/Lotus/...`).
  3. Validated type-scoped unique display name ONLY when caller lacks an ID and the normalized name resolves unambiguously within that entity kind.
- **Visual Treatments by Art Family:**
  - `direct`: Exact verified illustration (`contain` with family-specific focal padding so tall portraits, long rifles, wide blades, and glyphs fill the frame cleanly without clipping).
  - `blueprint_product`: Unclipped vector/high-DPI Warframe blueprint schematic background + crafted product illustration (`Brysko Blueprint` → Brysko portrait over blueprint; `100x Cipher Blueprint` → Cipher over blueprint + crisp corner `100×` badge that never covers the subject).
  - `blueprint_part`: Unclipped Warframe blueprint schematic background + exact Prime/Standard component part icon (`Ash Prime Chassis Blueprint` → Prime Chassis over blueprint, visually distinct from crafted `Ash Prime Chassis` and from `Ash Prime Blueprint`).
  - `relic`: Exact Era (`Lith`/`Meso`/`Neo`/`Axi`/`Requiem`/`Vanguard`/`Omnia`) × Refinement (`Intact`/`Exceptional`/`Flawless`/`Radiant`) asset + legible relic code badge (`A1`, `S18`, `I`–`IV`).
  - `riven`: Veiled Riven card for unrolled stacks; target weapon illustration framed in violet Riven treatment for `CustomRivenRecord`.
  - `shared_badged`: Documented shared game art (e.g., 17 Beast Claws using their exact breed portrait + subtle claw badge; MK I/II/III Railjack ordnance tiers; Fish Small/Medium/Large; Flawed Mods with cracked/flawed badge; Peely Pix / Tauron Antiques) with explicit provenance records.
  - `spoiler_concealed`: When an entry's `spoilerPrereq` / region is unrevealed under active `spoilerProtection`, conceals the image URL (zero network request for real art!), `alt` text, and title behind a dedicated redacted Transmission lock treatment; reveals real art immediately once authorized.
- **Cache Migration:** Cleanly deletes obsolete `tenno-hub-catalog-img-v1` Cache Storage entries once on startup without touching `localStorage`, `IndexedDB`, auth state, or unrelated caches; eliminates `URL.createObjectURL` eviction races completely because same-origin `/Tenno-Hub/media/v1/<hash>.webp` URLs use native browser HTTP/memory caching directly in `<img src="..." srcset="...">`.

---

## 4. Execution Sequence & Gates

1. **Phase 1 (Complete with baseline inventories):** Freeze `catalog-entry-inventory.baseline.json` and `catalog-display-inventory.baseline.json` independently of the new resolver.
2. **Phase 2A — Upstream Sync & Deterministic Same-Origin Asset Pack:**
   - Sync `ExportImages.json`, `ExportEnemies.json`, `ExportCodex.json` into `external/warframe-public-export-plus/raw/` with pipeline validation.
   - Build `scripts/syncCatalogMediaAssets.ts`, `scripts/generate/generateCatalogMediaManifest.ts`, `scripts/restoreCatalogMediaPack.mjs`, and `scripts/validateCatalogMediaAssets.ts`.
   - Fetch & validate 100% of WFCD + Public Export (`content.warframe.com/PublicExport`, `media.invisioncic.com`, `browse.wf`) + local assets, publish locked `catalog-media-pack-v1`, and verify `0` unresolved IDs across the entire Entry Inventory.
3. **Phase 2B — Unified `<CatalogThumb>` / `<CatalogHeroArt>` & Complete UI Rollout:**
   - Upgrade `CatalogThumb`, retire competing `entityImage.ts` / `DossierCatalogThumb` / `getSearchEntityImageUrl` / `ItemThumb` paths, and wire thumbnails + detail art across all 23 routes, `#search-detail`, `CatalogSearchPalette`, `NotificationBell`, `WorldState`, `Descendia`, `BuildPlanner`, `Goals`, `Relics`, `AccountProfile`, `Syndicates`, `StarChart`, `Requirements`, `Mastery`, `Prerequisites`, `Challenges`.
   - Add dev-only Image Review tab in `src/dev/DevProductDashboard.tsx` (excluded from `dist/`) and update tracker shards.
4. **Phase 3 — Exhaustive Verification, Contact Sheets, Negative Traps, 30-Run Benchmarks & Release:**
   - Generate and visually inspect light/dark rendered contact sheets covering all unique illustrations & compositions + before/after page screenshots.
   - Run 6 negative-control mutation traps (swapped Prime/base, wrong Mod art, missing blueprint layer, HTTP 200 HTML error, `opacity: 0` invisible thumb, omitted virtualized range) proving the verifier catches every failure.
   - Run full record & control matrix across Chromium, WebKit, and Firefox (`1440×900` desktop, `390×844` touch mobile, `320`–`1920` widths, 200% zoom, light & dark, cold/warm/offline/blocked-external-origins).
   - Run 30-run paired benchmarks (including cold `≤ 500ms`/`1000ms` and warm `≤ 150ms`/`250ms` first-viewport visible-correct thumbnails), independent adversarial `reviewer` sign-off, rehearsed rollback, PR CI, merge, live GitHub Pages deployment, and read-only live verification.
