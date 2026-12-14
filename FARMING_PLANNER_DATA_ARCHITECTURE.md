# Farming Planner data architecture

Updated: 2026-12-14
Status: baseline decisions; Milestone 1 implementation not started.

Baseline application build is green on `fd9ed14507fffdf05e1a8122ea4a36a42b3db426`; the inherited full-suite run is inconclusive. See `FARMING_PLANNER_VALIDATION.md`.

## Intended canonical model

1. **Canonical item** — versioned ID, item kind, exact source identities, category, display metadata and evidence-backed aliases. A crafted output and a blueprint are separate records, even when legacy metadata labels both with one name.
2. **Recipe** — stable recipe ID and output item ID; one or more blueprint requirements; aggregated ingredient requirements; output batch yield; runs, credits, time, blueprint consumption/reuse, prerequisites and source evidence. Alternatives remain separate recipes.
3. **Acquisition route** — reward item ID separate from source item/activity identity; source kind and context (node, enemy, vendor, relic/refinement/rotation, bounty stage, variant, event window), quantity, probability semantics, costs/currency, prerequisites, availability/freshness, confidence and provenance.
4. **Inventory allocation** — one shared ledger across active goals and intermediates. Track collected item stock, reusable blueprints, pending Foundry jobs, mastery and completion as distinct facts. Keep per-goal contributions and deterministic allocation traces.
5. **Maintainer override** — versioned add/remove/replace with rationale, evidence, scope and staleness checks, applied after source reconciliation.

## Identity and source rules

- Exact Lotus paths are the primary stable keys. An alias must include its evidence and scope; display-name equality alone never merges identities.
- Preserve existing catalog IDs when their semantics match. Explicitly separate legacy blueprint/output conflations through migration records; ambiguous quantities stay unresolved for review.
- Do not classify all /Lotus/Types/Recipes/ paths as blueprints. Preserve positional componentType only as archive evidence.
- A direct-drop weapon part remains a collectible item; a recipe is created only when source data proves it.
- Deduplicate by reward ID plus source identity and all material context. Reconcile fields by source priority: official tables, AlecaFrame where applicable, Wiki supplement, then documented maintainer override. Do not sum duplicate probabilities.
- Unknown source, cost or chance remains unknown. A 100% vendor row does not imply free purchase.

## Licensing and update boundary

AlecaFrame archive and personal save remain local-only pending permission. The eventual refresh command must accept a file override, discover the documented installation path, validate schema and archive paths, extract to staging, hash and record source metadata, generate atomically, be idempotent, preserve last-known-good output, support rollback, and succeed without AlecaFrame for public data refresh. The public deployment must use permitted source data only. No private endpoint or undocumented retrieval will be used.

## Migration contract

Store, Progress Pack and profile migration must preserve existing exact IDs, quantities, per-mod rank inventory, Riven data, prereq state and build-planner state. Exact unambiguous aliases can migrate automatically. Conflicting or semantically ambiguous item counts must remain reviewable; never duplicate ownership across an old output and newly separated blueprint.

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
