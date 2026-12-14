# Farming Planner data audit

Updated: 2026-12-14
Baseline: `fd9ed14507fffdf05e1a8122ea4a36a42b3db426`

## Source archive and integrity

The locally installed AlecaFrame json.7z is 3,993,370 bytes with SHA-256 31944791a2dbfe2336c742d3942550d35abf608250ba53609aa8561001faa23e. The archive listing contains 76 entries (71 files, 5 directories); no absolute, drive-qualified or parent-traversal paths and no duplicate paths were found. All 34 JSON documents parsed. The two known non-strict documents were handled only by their specific adapters: custom/shards.json has a trailing comma and custom/solNodes.json has two leading comment lines. No arbitrary input repair was used. No archive files were copied into the worktree.

The archive contains 25 category arrays with 20,105 unique category paths, 16,771 paths in custom/basic.json, and 793 root recipes. The category path sets have no duplicate IDs. Category acquisition arrays contain 70,783 rows across 4,459 records and 5,656 distinct location strings. Of those rows, 20,033 have a uniqueName property, 19,076 values are nonempty, and none equals the enclosing record path. Rows are heterogeneous evidence: type is a reward label; the containing record need not be the reward; uniqueName may be a source identity. They cannot be attached wholesale to the containing item.

The recursive craft graph has 14,657 node occurrences and 3,266 distinct paths. It contains 1,326 distinct outputs with children, including 533 nested outputs missing as top-level recipe roots. There are 472 role-1 nested blueprint paths absent from both the basic map and category arrays. The observed role counts are 793 role-0 root blueprints, 2,295 role-1 nested blueprints, and 10,776 role-2 dependency nodes (2,295 with children and 8,481 without). Maximum nesting depth is four edges. The supplied trees have no ancestor cycles or nonpositive counts. The union of basic metadata, category identities and crafting graph paths is 20,595. Batch yields include values other than one and repeated ingredient rows occur; role is positional evidence, not a global item type.

The relic archive contains 3,368 records and 20,168 reward rows, with 16,300 location rows. It contains 618 distinct reward paths; 159 are absent from basic and category metadata, while 607 occur in the crafting graph. There are seven empty placeholders and one Requiem Eterna distribution totaling 76%. Refinement, base relic, relic acquisition and reward table must remain separate concepts. Snapshot vaulted fields are not current availability and do not prevent opening an owned relic.

## Current repository data path

- Item identities are assembled in src/domain/catalog/loadFullCatalog.ts from generated WFCD identities, Overframe, Public Export Plus and legacy supplements. Existing canonical IDs are strings such as items:<exact Lotus path>.
- Crafting edges are generated from WFCD/Public Export/Wiki sources in scripts/generate/generateWfcdRequirements.ts and src/catalog/items/itemRequirements.ts. Wiki blueprint supplements and derived output-to-blueprint behavior are separate paths; no AlecaFrame recursive recipe table is currently ingested.
- Acquisition is assembled from numerous family adapters in src/catalog/items/itemAcquisition.ts and buildAcquisitionIndex.ts. A component-craftability fallback infers crafting from other component evidence rather than requiring an explicit recipe.
- Requirements and Farming share requirementEngine.ts but build separate flat requirement/farming snapshots and subtract inventory per catalog ID; this is not a global recipe-choice allocation ledger.
- Goals.tsx and GoalsTreeView.tsx separately traverse item requirements and ownership.
- Relic Planner uses relicGoalExpansion.ts to walk the generated relic-goal index, converts canonical IDs to display names, expands names/prefixes, and scores reward names. Relics.tsx has a display-name fallback when no relic is scored.
- Inventory uses the canonical catalog, store counts and acquisition index. Store state in src/store/store.ts and migration logic in src/store/migrations.ts persist exact catalog IDs, but no recipe-aware global allocation is shared with the other views.
- Requirements.tsx consumes prerequisites, node completion, mastery rank and Railjack intrinsics. Existing access checks are source-specific. Settings has no persisted accessibility policy for Farming Planner recommendations.
- DATA_WORKFLOW.md refreshes public WFCD/Public Export inputs and generated snapshots; no optional local AlecaFrame ingestion or last-known-good path exists.

## Deterministic Rhino Prime reproduction

Reproduction used a synthetic active item goal with catalog ID items:/Lotus/Powersuits/Rhino/RhinoPrime and quantity one, empty inventory, plus the baseline runtime APIs. No user profile was used.

Observed current output:

1. Rhino Prime correctly points to its main blueprint.
2. The main blueprint points to the Neuroptics, Chassis and Systems output paths and Orokin Cells.
3. Each part output expands directly into resource requirements. The explicit nested part blueprint paths exist only as path-labeled catalog records with empty requirements; they are not connected to their outputs.
4. buildRelicGoalItemNames produces the main blueprint and resource names, not the exact Neuroptics/Chassis/Systems blueprint reward identities. scoreRelicsForItems then matches the main blueprint by display name and misses those nested relic rewards.

Expected behavior: the graph keeps each part output and its exact nested blueprint as separate identities, links them by an explicit recipe relation, attaches relic rewards to the exact blueprint reward IDs, and returns the outstanding blueprint/part quantities from the same inventory-aware plan. Optional resource recipes must not be mistaken for required farming steps.

## Local inventory compatibility check

The installed personal save was passed through the existing decryption and production catalog matcher in memory. It is importable but incomplete, with zero hard parser issues, 33 warnings and 15 unresolved identity records. Section statuses were counted in memory: 30 imported, 9 partial, 57 excluded and 1 unclassified. These are aggregate coverage metrics only; no section names, record paths, owned quantities, ranks, player identifiers or fingerprints are included. The current unresolved count differs from the earlier handoff's count, so that handoff value is not current. Recipes and equipment remain separate sections; pending jobs and progression are not inventory.

## Caveats and next audit work

- Compare official drop tables with archive acquisition rows by semantic source context; do not deduplicate by location label or display name alone.
- Measure exact catalog and acquisition coverage by category after building the normalized dataset. Do not shrink denominators to hide missing or internal records.
- Archive aggregate counts above are audit metadata, not a redistributed runtime dataset. Source redistribution rights remain unverified.
