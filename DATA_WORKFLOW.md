# Data Workflow

Tenno Hub keeps upstream source files in `external/` and derived application
data in `src/data/_generated/`. The workflow requires Node.js 24.12 or
newer (CI pins 24.24.0; see `package.json` `engines.node`) and does not require
`curl` or `jq`.

## Same-origin catalog media assets

Tenno Hub serves deduplicated, content-hashed WebP thumbnails (`128px`) and hero renditions (`288px`) from same-origin `public/media/v1/` without committing raw upstream PNG/JPEG originals to Git:

- `npm run media:restore` (run automatically via `predev` and `prebuild`) verifies `public/media/v1/` against `scripts/data/catalog-media/pack-lock.v1.json` and downloads/extracts the immutable release pack (`catalog-media-pack-v1`) when absent.
- `npm run generate:catalog-media` regenerates `public/data/catalog-media.v1.auto.json.gz`, `src/data/_generated/catalog-media.v1.meta.json`, and `scripts/data/catalog-media/provenance-ledger.v1.json.gz`.
- `npm run validate:catalog-media` decodes every referenced WebP file via `sharp`, verifies exact baseline reconciliation and provenance parity, checks zero orphaned files, and runs 7 negative-control mutation traps.
- `npm run verify:dist-budget` enforces the published `dist/` ceiling (`<= 450 MiB`, leaving `> 570 MiB` headroom under GitHub Pages' `1 GiB` limit).
- `npm run media:sync` incrementally encodes new upstream icons and validates the complete pack. The data refresh workflow publishes a changed pack only after the snapshot passes validation, retaining historical packs on `catalog-media-pack-v1` for rollback.

## Acquisition research corpus

`npm run corpus:restore` uses the checked-in corpus lock, not the latest release
asset. **Sync Online Acquisition Research Corpus** stages the candidate lock as
an Actions artifact and publishes its content-addressed archive without changing
`main` or replacing an existing pack. To adopt a candidate, review changed
source citations, regenerate the acquisition ledgers and farming data, and
refresh the Pass B report against that archive. Submit the lock and its matching
outputs together in a PR; acquisition certification and Farming Planner
validation must pass before merge.

## Catalog search index

`npm run generate:data` regenerates the compressed catalog search index after
the catalog and acquisition inputs. Run `npm run generate:catalog-search` after
changing search entries or their inputs in isolation, then
`npm run audit:catalog-search` to verify the content fingerprint. The search
worker loads this index on demand. Browsers without worker or gzip stream support
use the same search scoring on the main thread.

## Upstream synchronization

The updater discovers the current top-level JSON inventory from each WFCD
repository's Git tree API, then downloads files pinned to that tree's commit.
This lets new category or drop-data files flow in automatically while avoiding
files that upstream has removed. Public Export Plus is synchronized from its
Git tree at a pinned commit using an explicit allowlist of path-keyed exports
and the English localization dictionary.

World State node names and regions are generated from the WFCD World State catalog and the Warframe items node catalog. Run `npm run refresh:data` to refresh the source snapshot and regenerate the dictionaries.

- `npm run update:data:check` downloads and validates all datasets, builds the
  candidate `All.json`, and reports changes without replacing workspace files.
- `npm run update:data` refreshes all datasets.
- `npm run update:data:warframe-items` refreshes only
  `external/warframe-items/raw/`.
- `npm run update:data:drop-data` refreshes only
  `external/warframe-drop-data/raw/`.
- `npm run update:data:public-export-plus` refreshes only the curated files in
  `external/warframe-public-export-plus/raw/`.

The item repository no longer distributes `All.json` as an upstream category
file. Tenno Hub generates it from all discovered category arrays plus the
required `Components.json` catalog. Component references are resolved with the
default `@wfcd/items` behavior described by WFCD:
the component catalog is indexed first, real category items override it, and
each referenced component keeps its upstream `itemCount`. Missing component
records, duplicate `uniqueName` values, malformed categories, missing required
files, and suspiciously shrinking datasets stop the update.

WFCD's `i18n.json` contains translations that Tenno Hub does not consume; it is
explicitly excluded. Gameplay descriptions and metadata are still read from the
category JSON files. The generated `All.json` is retained in the local raw
folder for existing application imports, but is never requested from upstream.

Drop-data discovery includes all top-level JSON files upstream currently
publishes. Tenno Hub's statically consumed tables are required; the upstream
`all.json` and `all.slim.json` convenience aggregates are included and
schema-checked when present, but are not required by runtime code. When
`all.json` is present, its core aggregate tables are required and every table
also present in a dedicated source file must exactly match that file. WFCD
currently omits `miscItems` from `all.json`, so that dedicated required source
remains the authoritative copy. The slim aggregate is a flattened array of
item/place/chance records.

The updater uses Node's `fetch`, retries transient HTTP failures, validates all
downloads in staging directories, and only swaps data after every requested
dataset has passed validation. A failed directory swap rolls all requested
datasets back. Repeated updates with unchanged upstream files preserve both
file content and sync metadata.

Public Export Plus discovery is intentionally allowlisted. Tenno Hub consumes
the English dictionary and item, ability-name, recipe, upgrade, arcane,
avionics, and booster-pack exports needed for exact path reconciliation. This
avoids copying unrelated mission, vendor, enemy, localization, and
presentation data. Its
path-keyed records supplement exact Lotus identities missing from WFCD and
Overframe. The generated identity catalog keeps only supported inventory
categories and resolves localized names from the English dictionary when
available. When an exported recipe has no localized result identity, its exact
recipe path is retained with a clearly marked path-derived label. Nested reward
references without a standalone item record do not become guessed catalog
identities. See
`external/warframe-public-export-plus/README.md` for the source and generator
contract.

Optional overrides:

- `WARFRAME_ITEMS_RAW_BASE=<raw-folder-url>`
- `WARFRAME_DROP_DATA_RAW_BASE=<raw-folder-url>`
- `WARFRAME_ITEMS_TREE_URL=<GitHub-tree-api-url>`
- `WARFRAME_DROP_DATA_TREE_URL=<GitHub-tree-api-url>`
- `WARFRAME_ITEMS_COMMIT_URL=<GitHub-commit-api-url>`
- `WARFRAME_DROP_DATA_COMMIT_URL=<GitHub-commit-api-url>`
- `WARFRAME_PUBLIC_EXPORT_PLUS_RAW_BASE=<raw-folder-url>`
- `WARFRAME_PUBLIC_EXPORT_PLUS_TREE_URL=<GitHub-tree-api-url>`
- `WARFRAME_PUBLIC_EXPORT_PLUS_COMMIT_URL=<GitHub-commit-api-url>`
- `GITHUB_TOKEN=<token>` for higher GitHub API rate limits

Raw-base overrides retain the legacy folder URL form and append each discovered
filename. Tree URL overrides must return a complete GitHub recursive tree
response. The separate commit endpoint supplies the immutable commit SHA used
for raw file downloads.

## Generate application data

Use `npm run generate:data` after refreshing upstream data. It first rebuilds
the complete `external/warframe-items/raw/All.json`, then regenerates lean
catalogs, Public Export Plus identity supplements, WFCD item and requirement
indexes, acquisition/source indexes, and relic indexes under
`src/data/_generated/`.
Each generated file is written to a sibling temporary file and atomically
replaced after serialization completes, so a failed write does not truncate an
existing artifact.

The Arcanes page supplements the Overframe list with usable WFCD arcane
records by their Lotus paths. It uses WFCD names, categories and rank data as
they change. The lean catalog generator checks that every usable record in
`Arcanes.json` can appear in the page and fails the refresh if one is missing.
This check runs as part of `generate:data` and the scheduled data refresh.

The shared Farming Planner recipe adapter also consumes a versioned exact-ID
product snapshot:

- `npm run generate:normalized-crafting`
- `npm run generate:data` runs the normalizer immediately after rebuilding
  WFCD `All.json`.
- Output: `src/data/_generated/wfcd-crafting-products.v1.auto.json`. It stores
  exact output and component IDs, aggregated component quantities, batch yield,
  credits, build time, blueprint consumption and source category. Root and
  nested recipes remain separate output actions.
- The runtime adapter joins an output to an exact blueprint through the
  explicit item requirement graph. The production compiler combines these
  records with the approved AlecaFrame contribution and permitted Wiki
  blueprint data. It reads the checked-in snapshot.
- Validate the result with the shared requirement adapter tests and
  `npm run build`; the public recipe schema is checked before use. Recipe
  identities, exact graph links and source gaps are documented in
  `FARMING_PLANNER_DATA_ARCHITECTURE.md` and
  `FARMING_PLANNER_VALIDATION.md`.

The Farming Planner's normalized acquisition routes use a separate generator:

- `npm run generate:normalized-acquisition`
- `npm run generate:data` runs it after the existing unified item-acquisition
  snapshot.
- The output is a gzip-compressed, schema-versioned route dataset at
  `public/data/acquisition-routes.v2.auto.json.gz`. Runtime code fetches and
  decompresses it only when structured routes are requested; it is not a large
  static JSON import in the main TypeScript graph.
- Small exact-ID companion indexes under `src/data/_generated/` support
  synchronous source lookup and relic reward identity matching.
- Exact reward-label resolution draws on the current WFCD `All.json` identity
  array and exact catalog IDs, alongside the scoped Public Export Plus and
  Overframe supplements. Parenthesized vendor annotations are retained in
  context and removed from the match string only when the base label resolves
  to exactly one catalog identity.
- Route rows retain source dataset, record key, exact reward identity,
  probability semantics, costs, inputs and context. Unmatched and ambiguous
  reward labels are reported and omitted rather than assigned to an enclosing
  item.
- The generator reads the approved, checked-in AlecaFrame snapshot and never
  requires an installed archive. Its source inputs and coverage limits are
  recorded in `FARMING_PLANNER_DATA_AUDIT.md` and
  `FARMING_PLANNER_VALIDATION.md`.
- The earlier public-only pass resolved 42,246 of 55,840 considered WFCD/Wiki reward rows
  into 41,736 semantic routes; it adds 581 explicit Overframe Market price
  routes and 429 exact maintainer source routes, for 42,746 total. Unmatched
  and ambiguous labels remain in per-dataset diagnostics. Prerequisites and
  live availability stay unknown unless evidence is available. Trading remains
  unsupported because no exact listing/price feed is checked in. The generated
  `src/data/_generated/acquisition-route-audit.v2.auto.json` records provenance,
  before/after resolution, no-route classifications and all 76 catalog-category
  coverage counts, including the approved AlecaFrame contribution.

## Versioned Farming Planner corrections

Maintainer corrections live in `scripts/data/farmingPlannerOverrides.v1.json`.
The current versioned set is intentionally empty. Supported entities are
`item`, `alias`, `recipe`, `source`, `prerequisite`, and `route`; supported
operations are `add`, `remove`, and `replace`.

Each entry requires a unique ID, an exact `targetKey`, a nonempty `scope` of
exact field-path/value matches, a specific rationale of at least 16 characters,
and one or more evidence records (`source`, `dataset`, `recordKey`, `field`,
`confidence`, and optional `sourceUrl`). Add operations require an absent
target and a `value` that matches the declared scope. Replace and remove
operations require `expectedBeforeSha256`, computed from the current target
with `farmingOverrideValueSha256` in `scripts/lib/farmingPlannerOverrides.ts`.
This detects drift: if the record disappears, changes, or leaves its exact
scope, generation prints a stale diagnostic and stops instead of applying the
correction to a changed record.

Illustrative replace skeleton (replace the angle-bracket placeholders and
provide a complete schema-valid replacement record before using it):

```json
{
  "id": "maintainer.correct-known-route",
  "entity": "route",
  "operation": "replace",
  "targetKey": "<exact stable route ID>",
  "scope": { "rewardItemId": "items:/Lotus/<exact reward path>" },
  "rationale": "Correct the documented reward identity for this exact route.",
  "evidence": [{
    "source": "wiki",
    "dataset": "wiki-drop-table-snapshot",
    "recordKey": "<exact source record key>",
    "field": "rewardItemId",
    "sourceUrl": "https://wiki.warframe.com/w/<page>",
    "confidence": "verified"
  }],
  "expectedBeforeSha256": "<64 hex characters from farmingOverrideValueSha256>",
  "value": { "<route field>": "<corrected value>" }
}
```

The normalized-crafting generator applies recipe entries. The normalized
acquisition generator applies item identity corrections before alias matching,
then source/prerequisite/alias and route operations at their post-reconciliation
stages. It writes versioned item/source overlay artifacts and records the
override revision/count in generated snapshots. `npm run generate:data` runs
both normalized generators; run `npm run generate:normalized-crafting` and
`npm run generate:normalized-acquisition` directly to review only those
outputs. Any stale entry blocks regeneration.

On 2026-12-14 the user explicitly confirmed permission to publish derived
routes from Overframe, Public Export Plus, and Wiki supplements. Keep source
provenance in every route and limit that permission to these derived routes.
The maintainer also confirmed written permission to publish the normalized
AlecaFrame global game-data contribution. Raw archives and personal saves
remain local. The approved snapshot and checksum are tracked under
`scripts/data/`.

Run `npm run refresh:alecaframe` to refresh the installed global archive.
Use `npm.cmd run refresh:alecaframe -- --archive <json.7z>` in PowerShell
for an explicit path. Add `--force` to reprocess an unchanged archive.
The command validates and normalizes global members, reports changes, rebuilds
and checks production data, runs `test:farming-data`, and restores managed
outputs on failure. Review the
Git diff before committing. The scheduled refresh uses the checked-in approved
snapshot and checks that it remains unchanged.

`npm run refresh:official` downloads the Digital Extremes drop-table page and
validates its parsed sections before replacing the compressed official snapshot.
Use `npm.cmd run refresh:official -- --html <page.html>` for a local copy.
`npm run refresh:wiki-circuit` refreshes the pinned Wiki Steel Path Circuit
reward identities and weeks. Supply a saved MediaWiki parse response as the
first argument to reproduce a revision. Ambiguous identities are reported.
`npm run refresh:data` refreshes upstream feeds, official tables and the Circuit table, then builds
from the approved AlecaFrame contribution. It never requires an AlecaFrame
installation. `generate:source-catalog` compiles the runtime source index as
part of `generate:data`.

Run `npm run validate:farming-production` to check production references and
shared planner behavior. For a private account replay use
`node --import tsx scripts/validateProductionFarming.ts --snapshot <lastData.dat>`.
The snapshot is read in memory and only aggregate results are printed.

WFCD drop-data rows retain their source attribution. The production generator
compares them with the versioned Digital Extremes table snapshot and promotes
only matched official contexts and fields. The reconciliation report records
unmatched and conflicting rows for review.

The legacy upgrade identity fallback is pinned to the 2018-01-20
`IhToN/warframe-item-data` snapshot. Its generator emits only exact records
absent from Overframe, WFCD, and Public Export Plus, and runs after the
maintained Public Export generator. Current catalogs take precedence at
runtime. The upstream repository includes an MIT license, but Tenno Hub does
not treat that notice as a separate license for Digital Extremes game data.
See `external/ih-ton-warframe-item-data/README.md` for provenance and update
constraints.

To regenerate only the aggregate, run:

```bash
npm run generate:warframe-items-all
```

This command requires current category files and `Components.json`. It fails on
unresolved references instead of emitting partial crafting data.

## One-step refresh

```bash
npm run refresh:data
```

This updates the raw datasets and World State node dictionary, then runs `generate:data`. To review changes
before writing, first run `npm run update:data:check`.

## Automated refresh and recovery

GitHub Actions runs the `Refresh Warframe Data` workflow daily at 08:17 UTC and
also supports `workflow_dispatch`. It checks out the latest `main`, runs
`npm run refresh:data`, validates the raw feeds and generated snapshot sizes,
runs the focused data-pipeline tests and source audit, and builds the app. It
commits validated raw and generated data directly to `main` without a pull
request. The same workflow deploys GitHub Pages after the commit because a
push made with `GITHUB_TOKEN` does not trigger another workflow.

The updater rejects source files that shrink by 90% or grow by more than 10x;
the generated snapshot guard applies the same bounds to every JSON artifact.
External-data automation permits only the currently documented WFCD defects:
up to 13 `all.slim.json` rows with a `"NaN"` chance and one Intact relic row
missing `relicName`. Any new defect, extra occurrence, malformed table,
unresolved source, failing focused test, or build error blocks the commit. The
strict `npm run validate:external-data` command remains available and still
fails on any integrity defect.

Before an update commit is pushed, the workflow tags the previous `main` as
`warframe-data-backup-<run id>`. Each data commit also remains in `main` history.
To roll back an accepted snapshot, revert that automated data commit; the
regular main-branch workflow will redeploy the restored data.

## Wiki blueprint data

The Lua-style wiki blueprint dump remains a separate source:

- Input: `external/wiki/blueprintsDatabase.txt`
- Command: `npm run generate:wiki-blueprints`
- Output: `src/data/_generated/wiki-blueprints.auto.json`

## Validation

After a refresh, run:

```bash
npm run validate:sources
npm run validate:external-data
npm test
npm run lint
npm run build
```

The scheduled workflow uses `npm run validate:external-data:refresh`,
`npm run validate:data-snapshot`, `npm run validate:sources`,
`npm run test:data-refresh`, and `npm run build` as its automated gates.

The automated tests include source-inventory discovery, required-file checks,
component aggregation and resolution, extreme growth/shrink detection, and
rollback of failed multi-dataset replacements. External validation also cross-checks each
normalized mission-reward relic key against the named Intact relic catalog.
At the checked-in snapshot verified on `2026-12-26` (`npm run validate:external-data:refresh`):

- **`warframe-items`** (`external/warframe-items/raw/.last-sync.json`, synced `2026-12-22`): 26 upstream JSON categories at commit `a4ee6215fd471469ecf33df14d62a720bea37d61`; complete local `All.json` has `20,743` unique aggregate items.
- **`warframe-drop-data`** (`external/warframe-drop-data/raw/.last-sync.json`, synced `2026-12-18`): 23 top-level JSON files at commit `6e95fef8c4aa2f083688d0e3aefa3ea1ffd7b264`. Bounded known-exception verification (`scripts/lib/externalDataPipeline.ts`) pins exactly **13** `"NaN"` chance rows in `all.slim.json` and **1** Intact Requiem row (`_id: "1079b963198b4fb65b08b3278e26245b"`) missing `relicName` in `relics.json`. Any unrecognized defect or count increase fails closed; `npm run validate:external-data` (strict) is never widened. Re-verify exact counts on every refresh (`npm run update:data:check` then `npm run validate:external-data:refresh`) rather than assuming historical counts remain unchanged.
- **`warframe-public-export-plus`** (`external/warframe-public-export-plus/raw/.last-sync.json`, synced `2026-12-22`): curated allowlist at commit `8ca032d0c3379476c8623d7361ad057a569d0ecc`.
- **`warframe-patchlogs`**: `922` patchlog entries passing schema validation.

At the current upstream snapshot, `npm run generate:data` creates 3,934 relic
mission reward rows. This includes both rotational reward tables and flat
reward arrays (used by Sanctuary Onslaught); refinement suffixes such as
`(Radiant)` resolve to the same canonical base relic key.

`npm run validate:external-data` currently reports two source defects. WFCD's
supplemental `all.slim.json` has 13 invalid `chance` fields (`"NaN"` at
zero-based record indices 13,808, 13,809, 14,454, 15,261, 15,264, 15,395,
15,650, 16,906, 16,921, 16,924, 16,928, 18,124, and 18,706). WFCD's
`relics.json` also has one Intact Requiem row at index 3,181 with no
`relicName`. The updater retains every source row verbatim and reports both
defects. The unnamed relic cannot be assigned a canonical identity, so it is
not synthesized into the runtime relic catalog; strict validation remains
failing until WFCD supplies its name. Do not guess an identity or normalize or
delete the invalid slim reward records. The required per-table files and
`all.json` aggregate have no `"NaN"` chance values at the same snapshot.

## Separate third-party catalog defects

The application catalog also incorporates `external/overframe-gg/items.json`,
which is outside these two WFCD update commands. The source audit currently
finds four zero-source recipe parts in that catalog: Sagek Prime Stock and the
standard Snipetron Barrel, Receiver, and Stock. None is present in the freshly
generated WFCD `All.json` recipe graph. Current game references show that Sagek
Prime uses only a Barrel and Receiver, while the standard Snipetron is built
from its main blueprint and ordinary resources, not those three parts. These
are third-party catalog records with no valid independent acquisition source;
they remain visible in the audit rather than receiving invented source data.
See [Sagek Prime](https://wiki.warframe.com/w/Sagek_Prime) and
[Snipetron](https://wiki.warframe.com/w/Snipetron).

## Troubleshooting

- **GitHub API returns 403:** set `GITHUB_TOKEN` and retry. The updater reports
  the failing API URL and HTTP status.
- **A required file is missing:** check the repository's current `data/json`
  or `data` inventory. Required files are used by direct runtime imports; do
  not bypass the check. Update the application imports and requirements only
  after confirming an upstream rename or removal.
- **An unresolved component is reported:** inspect the named parent and
  `uniqueName` in the category payload and `Components.json`. This is an
  upstream data defect until WFCD's source resolves it; do not generate a
  partial aggregate.
- **A shrink check fails:** compare the affected source at the pinned commit
  with the current raw file. If upstream intentionally removed records, review
  the application impact before adjusting its required-source contract.
- **No network access:** `update:data*` and `refresh:data` require HTTPS access
  to `api.github.com` and `raw.githubusercontent.com`; generation from already
  synchronized data remains local.
