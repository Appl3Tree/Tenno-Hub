# Farming Planner data architecture

Updated: 2026-12-14
Status: Milestone 1 model and local refresh complete; Milestone 2 route normalization active.

The feature branch is based on `origin/main` at `57427705`. The M0 baseline build is green at `fd9ed145`; the inherited full-suite run is inconclusive. See `FARMING_PLANNER_VALIDATION.md`.

## Intended canonical model

1. **Canonical item** — versioned ID, item kind, exact source identities, category, display metadata and evidence-backed aliases. A crafted output and a blueprint are separate records, even when legacy metadata labels both with one name.
2. **Recipe** — stable recipe ID and output item ID; one or more blueprint requirements; aggregated ingredient requirements; output batch yield; runs, credits, time, blueprint consumption/reuse, prerequisites and source evidence. Alternatives remain separate recipes.
3. **Acquisition route** — reward item ID separate from source item/activity identity; source kind and context (node, enemy, vendor, relic/refinement/rotation, bounty stage, variant, event window), quantity, probability semantics, costs/currency, prerequisites, availability/freshness, confidence and provenance.
4. **Inventory allocation** — one shared ledger across active goals and intermediates. Track collected item stock, reusable blueprints, pending Foundry jobs, mastery and completion as distinct facts. Keep per-goal contributions and deterministic allocation traces.
5. **Maintainer override** — versioned add/remove/replace with rationale, evidence, scope and staleness checks, applied after source reconciliation.

## Identity and source rules

- Exact Lotus paths are the primary stable keys. An alias must include its evidence and scope; display-name equality alone never merges identities.
- Runtime IDs keep the existing `items:/Lotus/...` and `mods:/Lotus/...` forms. The local normalized model retains each exact path and separate `items:` or `mods:` catalog identity.
- Do not classify paths under `/Lotus/Types/Recipes/` as blueprints by path. Runtime recipe identity requires explicit `RecipeItem`/`ProductCategory` metadata and an exact `resultItemType`; the local AlecaFrame adapter records component roles 0/1 as blueprint evidence.
- The local item model unions the 23 collectible category arrays with `custom/basic.json`; `Node` and `Quests` arrays are parsed as source/progression entities and excluded from collectible items.
- Nested recipes remain separate from their parent requirements. The parent consumes the nested output once; that output's own recipe carries its aggregated ingredients. The normalized model stores batch yield, credits, time and `consumeOnBuild` state.
- A direct-drop weapon part remains a collectible item; a recipe is created only when source data proves it.
- Deduplicate by reward ID plus source identity and all material context. Reconcile fields by source priority: official tables, AlecaFrame where applicable, Wiki supplement, then documented maintainer override. Do not sum duplicate probabilities.
- Unknown source, cost or chance remains unknown. A 100% vendor row does not imply free purchase.

## Licensing and update boundary

AlecaFrame archive and personal save remain local-only pending permission. The optional `refresh:alecaframe` command accepts a file override, discovers the documented installation path, validates required archive paths and JSON schemas, stages fixed members, hashes the source, writes atomically, is idempotent, preserves last-known-good output and supports validated rollback. Its generated file is ignored under `.local-data/alecaframe/` and is never imported by the public runtime. The public deployment must use permitted source data only. No private endpoint or undocumented retrieval will be used.

The official [AlecaFrame FAQ](https://docs.alecaframe.com/faq.html) says the application is not open-source, and its [About page](https://docs.alecaframe.com/about) reserves rights. The [documentation site](https://docs.alecaframe.com/) is MIT-licensed, which does not establish redistribution rights for the app archive or derived data. Keep those data local until rights are established.

## Migration contract

Store persistence remains schema v2 / persistence version 9 because this milestone keeps the existing exact `items:` and `mods:` IDs and adds no user-state fields. Migration and Progress Pack regressions preserve a component output count and its separate blueprint count, goals, mod/arcane ranks and prerequisite state. Existing Riven, per-mod rank and saved-build formats remain untouched. Exact unambiguous aliases can migrate automatically. Conflicting or semantically ambiguous item counts must remain reviewable; never duplicate ownership across an old output and newly separated blueprint.

## Rejected approaches

- Global suffix insertion/removal or Component-to-Blueprint renaming.
- Display-name-only identity joins or enclosing-item attribution of heterogeneous drop rows.
- Recursive expansion that makes every nested recipe a mandatory farming strategy.
- Summing duplicate chances from different representations.
- Treating missing source rows or inventory sections as verified zero.
- Publishing the local AlecaFrame-derived item/recipe/acquisition catalog before rights are resolved.

## Decision log

- 2026-12-14 — Start from current fetched origin/main in an isolated branch because the original checkout contains extensive uncommitted work.
- 2026-12-14 — Use exact path identity plus explicit recipe edges as the Rhino Prime baseline requires separate part blueprint and output records.
- 2026-12-14 — Local source and personal inventory inspection may inform local validation; only aggregate privacy-safe findings may enter project documentation.
- 2026-12-14 — Treat component-role blueprint evidence as a kind refinement of a collectible component, while retaining its source category tag.
- 2026-12-14 — Do not bump persisted state for M1 because canonical catalog IDs remain unchanged; cover distinct output/blueprint counts through migration and backup tests.
- 2026-12-14 — Delay acquisition-route exact-ID joins to M2; the route reward ID and its mission, vendor, enemy or relic source remain separate entities.
