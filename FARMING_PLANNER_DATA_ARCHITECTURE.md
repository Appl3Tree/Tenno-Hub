# Farming Planner data architecture

## Acceptance corrections — December 16

Goals uses the shared catalog requirement plan for its tree and allocated
inventory counts. Crafted components terminate their branches when owned.
Blueprints remain separate identities. Relic Planner uses the exact generated
inventory identity map across refinement levels and keeps owned vaulted relics
visible by default. Browsing all relics remains available without goals.

These runtime changes do not alter the maintainer-managed AlecaFrame
contribution, source precedence, generated catalog or personal-data boundary.

## Final candidate architecture — December 16

The approved AlecaFrame global contribution is a build input, never a browser
import. Production features share exact item, recipe, acquisition, relic and
reverse dependency identities. Official drop tables take precedence over
AlecaFrame and Wiki evidence within the same context; additional valid routes
are retained. Scoped maintainer corrections carry evidence.

Maintainers run `npm run refresh:alecaframe` to discover the installed archive,
or `npm run refresh:alecaframe -- --archive <path-to-json.7z>` for an explicit
path. The command compares the archive hash, reports changes and warnings,
validates generated data and restores managed files on failure. Use
`--force` to reprocess an unchanged archive. Review the generated diff and
validation output before committing the approved contribution and datasets.
The scheduled refresh uses the checked-in approved contribution when no
archive is installed; it must not replace it with public-only data.

The personal `lastData.dat` importer remains local. Its optional progression
preview accepts explicit completed quest flags and recognized syndicate ranks.
It does not infer node or junction completion from introductions, claimed
rewards or inventory, or infer Steel Path access. Players can record these
through Prerequisites, Star Chart and Syndicates. Personal data is never a
production generation input.

## Previous architecture notes — historical

## Current release-candidate architecture — December 16

The approved AlecaFrame contribution remains a maintainer-managed build input.
All deployed features consume the same canonical identities, recipes, sources,
relics and reverse dependencies. No game-data import is required. Personal
inventory and progression remain local and never enter shared datasets.

Source precedence remains official drop tables, AlecaFrame, then Wiki, with
scoped maintainer corrections. Evidence is reconciled per field and context.
Grandmother exchanges carry exact item-denominated input quantities.
Special Warframe routes retain exact blueprint identities and unknown
prices where no price is established. Fish processing retains species,
size, input and yield. Internal and inherent records have explicit evidence.

Source prerequisites are inherited conservatively. Explicit completed gates
can verify access, explicit incomplete gates can lock a route, and missing
or incomplete evidence remains unverified. Alternatives are evaluated
independently. The default planner ranks verified opportunities first and
displays useful unverified sources separately. Accessible-only excludes
unverified routes. Ignore-prerequisites remains available. Owned vaulted
relics are usable without assuming current acquisition.

Expanded route evidence shows expected eligible rolls for a single success
when a known probability supports the calculation. The estimate assumes
independent repeats of the same reward table. Conditional and unknown
probabilities remain unestimated, and no mission duration is assumed.

The disposable navigation benchmark mounts the actual app with in-memory
storage before loading it. It never reads or changes a player profile.
The regular application has no benchmark-specific storage behavior.
CI regenerates from the approved checked-in contribution and validates
production data without an installed AlecaFrame application. Compressed
files are compared by decoded payload if platform compression differs.

Source text checksums normalize CRLF to LF so Git checkouts on Windows
and Linux produce the same provenance hashes. Binary archive checksums
remain byte-exact.

## Previous checkpoint — December 16 (historical)

The approved maintainer-managed AlecaFrame contribution remains a build input.
All features share exact catalog, recipe and acquisition identities. Personal
inventory stays in the browser. Visitors need no game-data import.

The fixed-point audit proves an item through a supported route and all of its
inputs, or through a recipe and all of its ingredients and blueprints. Vaulted
relics require ownership. Unknown access and timing remain separate from proof
of a source. The audit does not establish a particular player's progression or
affordability.

The shared planner expands processing and item-denominated vendor costs, keeps
batch yields and reusable blueprints, and retains alternative relic sources.
Exact relic identities are interned by source, including refinements. Reserving
a relic for an estimated attempt never guarantees a random reward.

Standard official missions inherit established node gates. Events and special
modes retain partial or unknown gates. Regional pickups have unknown rates.
Resource processing and Zariman activities retain their evidence and inputs.
Official addition IDs include both reward and source context. The Lanthorn
identity override is scoped to official mission and bounty rewards and excludes
the separately identified bundle.

Compact access is checked against the full production routes. Detailed evidence
loads by item on demand, without requesting the full route snapshot for normal
planning. Unknown gates remain unverified in recommendations.

## Earlier source access and recommendation model

The build inherits exact source gates into the compact route access index.
Route gates are combined with source gates; alternatives are evaluated as OR
choices, with all gates required within each alternative. Partial evidence
stays partial. Source availability is promoted only when the source records
agree, and explicit route windows take precedence. Nightwave rotating helmet
offers retain their cost and provenance without marking all Nightwave offers
as rotating.

Requirements uses the same shared allocation as Goals and Relic Planner.
When no accessible overlap is available, it can show sources to verify without
ranking them as accessible. Source and item spoiler filters also apply there.
Detailed route evidence is loaded by item on demand; the full route snapshot
is not needed for normal planning. Personal inventory remains browser local.
Ability override records are classified as internal only when their result is
an ability definition and they have no route or crafting use. The generated
audit retains the exact result path and the runtime uses the internal ID index.
Market blueprint variants use exact StoreItems paths and result identities to
preserve their different output quantities and Credit prices.

## Production deployment model

The deployed application uses one catalog, recipe graph, acquisition index and
relic model. Visitors receive these without importing game data. The personal
`lastData.dat` importer remains local to the browser and never supplies shared
game data.

Maintainers refresh the approved global contribution with
`npm run refresh:alecaframe` or
`npm run refresh:alecaframe -- --archive <json.7z>`. The command checks the
archive hash, validates the global-only normalization, reports record changes,
generates production data and runs integrity checks. Failed generation restores
the previous managed outputs. The default archive is
`%LOCALAPPDATA%\AlecaFrame\cachedData\json.7z`.

The checked-in `scripts/data/alecaframe-approved.v1.json.gz` is a normalized
build input. Its checksum and maintainer-confirmed written redistribution
permission are recorded in the adjacent metadata file. The raw archive and
personal saves are excluded. CI reads the approved input and never discovers
the local archive. Missing or mismatched input stops generation.

`generate:data` projects exact identities, compiles the shared recipe and
reverse-dependency indexes, and reconciles acquisition routes. Official evidence
has priority over AlecaFrame and Wiki evidence for the same context and field.
Explicit maintainer corrections apply last. Distinct acquisition methods remain
separate. Unclassified locations and conflicting fields remain unknown and are
reported in `farming-alecaframe-reconciliation.v1.auto.json`.

Relic acquisition locations apply only to intact relics. Refined relics retain
their reward identities and refinement probabilities without acquiring the
intact relic's mission drop routes.

Exact vendor labels resolve to existing Conclave, Holdfasts and Simaris
identities where the named vendor and rank are supported. Other labels remain
unresolved until their source identity can be established.
Syndicate ten-pack identity overrides are scoped to vendor listings. The
generator validates the target against the exact catalog alias candidates.
Named vendor tiers use existing tracked rank milestones where a match exists.
Partial prerequisite evidence survives duplicate-route reconciliation.

Exact blueprint StoreItems paths are paired with their underlying recipe paths
when both catalog names agree with the path leaf. The inventory wrapper retains
the source routes with a citation for that correspondence. Official flat tables
can add rewards when the source and table context are already established.

Partial prerequisite evidence survives reconciliation when a higher-priority
complete list is unavailable. Exact Overframe research ingredient fields also
identify Clan research blueprints. The generator retains generic research when
the source path does not establish a specific lab.

The source catalog is also compiled during generation. Runtime consumers read
the generated source index and the shared override rules without rebuilding
the source catalog from the full upstream item feed. The official refresh
parses the complete published drop-table page into a versioned compressed
snapshot. CI can regenerate from that snapshot and the approved AlecaFrame
input without access to the maintainer's installation.

The pinned Wiki Circuit table supplies exact adapter rewards and week labels.
Its routes retain the separate Cavalero purchase option and its Platinum cost.
The vendor identity is a versioned source override with Wiki evidence.

The production route buckets, source index, route access index and intact relic
tables derive from the same reconciled routes. Relic tables with incomplete
evidence retain the public fallback and only resolve uniquely matching slots.
The access index interns repeated source, prerequisite and access records.
Runtime consumers decode the requested item and source on demand.
The catalog, crafting trees, shared requirements, goals, farming and relic
views read these production artifacts.

## Historical checkpoints

The sections below record earlier implementations and measurements. Their
references to browser-local game-data imports describe superseded checkpoints.

## Current runtime architecture

The public catalog and compact source index work without an import. Imports & Backups can select a user-supplied archive for processing in a browser Worker. The normalized supplement is stored atomically in IndexedDB and can be inspected, replaced, validated or removed. The raw archive and personal save are never bundled or sent to a server. The local overlay supplies exact identities, recipes, routes and relic tables to the same shared models used by all planner features.

Public acquisition details use 128 stable hash buckets and an eight-bucket cache. The complete compressed snapshot remains available for generation and validation; normal detail views fetch one bucket. A compact public index resolves local mission locations only when region, node, mode and event identity match recorded public contexts. Rotation and event state remain part of reconciliation. Maintainer overrides take priority, followed by official evidence for the same context, then the local supplement and permitted public sources. Unknown fields stay unknown.

The generated internal-record index keeps hardcoded keys and explicitly internal sources out of farming recommendations while retaining them in the coverage denominator.

The availability index distinguishes explicit permanent, event, rotation and retired evidence. Relic vault markers and active Varzia offers are evaluated separately. Vaulted relics require recorded ownership before their route can be treated as usable. No source window or prerequisite is inferred from a missing record. Earlier descriptions below refer to the previous implementation.

Generic Nightwave offerings include permanent and rotating items. Their shared source is classified as unknown until offering-level evidence is available; treating the whole source as rotating would hide permanent offerings.

Updated: 2026-12-14
Status: M3 is implemented with focused validation. M0, M1, M2, M4 and M5 remain open against their acceptance criteria; see the work status for evidence.

The feature branch is rebased onto `origin/main` at `e6dff85c`. The M0 baseline build is green at `fd9ed145`; the inherited full-suite run is inconclusive. See `FARMING_PLANNER_VALIDATION.md`.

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
- Deduplicate by reward ID plus source identity and all material context. Reconcile comparable fields by the implemented hierarchy: maintainer override (explicit exception), official table, AlecaFrame where applicable, Wiki supplement, then the WFCD/Public Export Plus/Overframe identity supplements. WFCD mirrored drop rows are not promoted to official evidence without row-level verification. Same-priority disagreement remains unknown. Do not sum duplicate probabilities.
- Unknown source, cost or chance remains unknown. A 100% vendor row does not imply free purchase.
- Route evidence describes the dataset actually read. WFCD `warframe-drop-data` rows stay attributed to WFCD until checked against current Digital Extremes tables; the DE URL in the route manifest is a reference, not row-level verification.

## Milestone 2 route representation

- Public route rows use exact `rewardItemId` values and preserve the distinct `sourceId`, table/context, quantity, chance semantics, costs, inputs, prerequisites, availability and evidence. Exact alias matching normalizes Unicode and whitespace only. The current route alias index uses exact catalog identities from WFCD `All.json`, plus scoped Public Export Plus/Overframe identity supplements; newly covered resource identities include Ticor Plate and Ayatan Amber Star. Explicit Overframe market prices add 581 cost-based routes. Exact maintainer source-ID mappings add 429 supplemental routes; broad crafting, internal, variant-family, or duplicate source-label fallbacks are excluded. Missing or multi-ID labels stay unresolved.
- The generator validates the full schema, then writes `public/data/acquisition-routes.v2.auto.json.gz`; runtime fetches it on demand. Compact generated indexes provide exact intact-relic reward IDs and merge route source IDs into existing synchronous catalog source lookups.
- Reconciliation groups only equal reward ID, normalized source alias, source ID, source kind, full table context, quantity and input requirements. Exact enemy record IDs and row-level rotation values are retained when upstream tables use repeated display names or flat arrays. Parenthesized vendor annotations are stripped for resolution only when the unannotated item label is unique; the original label and seller remain in route evidence/context. It does not merge across different rotations or known table identities. Exact duplicate rows retain record evidence. Field-level evidence applies source priority to conflicting comparable values; conflicting values at the same highest priority become unknown. Values are never summed. Known standing/cost fields have direct evidence.
- Source manifests include an observed date and SHA-256 for each checked-in source snapshot; the DE reference records the date it was checked, not an ingested data snapshot. The current pinned dates are recorded in `FARMING_PLANNER_DATA_AUDIT.md`.
- The current 42,746-route snapshot contains 41,736 routes from WFCD/Wiki reward rows, 581 explicit Overframe market-price routes, and 429 exact maintainer-mapped routes. It contains 4,533 exact reward catalog IDs overall, 2,697 of them in the 5,998-item displayable inventory set; 1,836 additional IDs are valid non-displayable blueprint/intermediate targets. Of 3,301 displayable IDs without routes, 7 have explicit unavailable evidence, 3,294 remain unclassified gaps, and none are internal-only; all 4 internal-only identities currently have routes. These cases remain visible in the generated audit rather than receiving synthetic acquisition methods. Four selected contexts match the current DE table and are covered by source fixtures, but this is not proof that every mirrored row matches. Live availability is unknown on 42,723 routes and retired on 23; prerequisites are unknown on 42,360 and partially known on 386. Unknown means the source does not establish the state, not that the route is unlocked or unavailable. Trading routes remain unsupported because the checked-in source corpus has no exact trade listing/price data.
- Local AlecaFrame category `drops` use `type` as the reward label and treat `uniqueName` as a source relic only after exact category-path resolution. `Relics.json` reward IDs use `rewards[].item.uniqueName`; location and refinement records remain separate. Category chances stay unknown. Exact-source semantic dedup merges category and relic reward representations without adding probabilities. All outputs remain under ignored `.local-data/alecaframe/`.

## Milestone 3 shared requirement allocation

- Public craft actions are normalized from WFCD `All.json` into `wfcd-crafting-products.v1.auto.json`. The adapter joins each output to its exact blueprint catalog ID through explicit requirement-graph evidence; it does not synthesize IDs by name or suffix. Wiki supplements provide validated nested recipes when `All.json` lacks the output record, with exact blueprint identity, materials, credits and time when documented.
- `sharedRequirementEngine.ts` is pure and receives exact item definitions, route options with access state, recipe alternatives, sparse exact stock, optional pending crafts, credits, explicit craft/acquire preferences and goal priorities. `buildCatalogSharedRequirementPlan()` adapts the app catalog and normalized route-source index. `Requirements`/`Farming`, `Goals`, `Inventory`, item detail/Crafting Trees and Relic goal selection now call this shared model or consume its exact allocation output.
- Deterministic allocation processes active goals by descending explicit priority, then original goal order. A directly accessible route is the default choice when an output also has an optional recipe. Exact craft preference is available for detail trees and explicit planning. Candidate recipes are ranked by blocked-status severity, outstanding source quantity, missing credits and stable recipe ID. Every chosen node retains goal identity, exact item ID, quantity, ownership allocation, pending/planned quantity, recipe, route state and uncertainty.
- Owned output stops its recipe branch. Owned output blueprints satisfy only their blueprint requirement; ingredients remain separate. Reusable blueprints are shared across craft actions, consumed blueprints are allocated per run, and unknown consumption conservatively reserves one per run while marking the plan uncertain. Known batch surplus can satisfy later goals. Mastery and completion are not stock.
- Missing inventory keys are marked `inventoryRecorded: false`; the engine can produce a working estimate but consumers must present that estimate as provisional rather than verified zero. Credits have the same explicit unknown state in the pure engine. The current tracker inventory exposes item counts and credits but has no trustworthy pending-Foundry field, so `pendingCrafts` is an engine input only and runtime UI does not claim live job awareness.
- Syndicate rank-up materials are still supplied by the vendor requirement catalog rather than recipe goals. `Requirements` allocates shared goal stock first, then applies remaining stock to vendor demand; Farming restores only the uncovered vendor demand beside the shared plan. This keeps rank-up farming visible without duplicating owned stock.
- Inventory weapon reverse-use tags are generated from exact normalized recipe inputs. Duplicate requirements aggregate within one recipe; alternative recipes remain alternatives and display a min/max quantity range (including zero when an alternative does not use that weapon). Active-goal allocations are shown separately from potential uses. Aklex's Lex requirement is exact and totals two.
- Relic Planner filters the same shared plan to exact reward IDs from intact relic tables. It receives the same effective derived prerequisite state as Requirements and Inventory; vaulted acquisition state remains separate from opening an owned relic.
- The M3 correctness check exhaustively enumerates the tiny two-recipe stock-allocation case; larger workloads remain bounded deterministic planner results, not a claim of globally optimal recipe strategy. Current production build emits a 2,079.48 kB (144.65 kB gzip) `sharedRequirementCatalog` chunk. No user-facing response-time or mobile performance claim has been measured.

## Milestone 4 farming UX, access and preferences

- Farming defaults to overlap-first ranking. Route groups are ordered by accessible needed-item coverage, active goals served, distinct items, then remaining quantity. The interface exposes each rank reason and preserves source chance semantics, rotation/context, costs, source evidence and unknown states; it does not invent mission durations.
- Targeted mode remains available when one item is the focus. Mission, relic, vendor, quest/clan and crafting-ready work are identifiable as separate source families. Route evidence expands to the exact source datasets and identity references used by reconciliation. Hidden goal items remain attributed to goals and require explicit reveal.
- Preferences are versioned at `tnh.farmingPlanner.preferences.v1` in browser local storage, separate from profile progress. Defaults are `prioritize-accessible` and spoiler protection enabled. The three access modes are Accessible only, Prioritize accessible and Ignore prerequisites. Spoiler protection gates Tau/Duviri chart and route details until existing quest prerequisites are complete; disabling it never modifies those prerequisites.
- The same effective prerequisite state feeds the shared requirements/acquisition views. Accessibility changes route ordering/visibility and does not rewrite quest completion, source availability evidence or the underlying progression graph. Unknown access stays explicitly unknown.
- The normalized route loader accepts standards-compliant fetch responses already decoded by the browser when `Content-Encoding` has been applied, and recognizes raw gzip streams with `DecompressionStream`; it validates the decoded route schema before caching.
- Latest route data is 6,276,683 bytes compressed and 84,531,990 bytes decoded. The 2026-12-14 Vite build emits `sharedRequirementCatalog` at 2,080.46 kB (144.98 kB gzip), source catalog at 7,152.18 kB (919.19 kB gzip), and full catalog at 13,754.54 kB (1,162.54 kB gzip). These sizes do not establish browser heap or mobile response time; see `FARMING_PLANNER_BENCHMARK.md`.

## Versioned maintainer overrides

- The canonical file is `scripts/data/farmingPlannerOverrides.v1.json`; it currently contains no overrides. Entities are item, alias, recipe, source, prerequisite and route. Operations are add, remove and replace.
- Each record has a unique ID, exact target key, at least one scope field compared by exact equality, a specific rationale, and source evidence with dataset, source record key and field. Replace/remove also carry the SHA-256 of the exact pre-change target computed with `farmingOverrideValueSha256`; add requires an absent target and a value that matches its declared scope.
- Generation applies item identity corrections before reward-label matching, recipes during normalized crafting generation, and source/prerequisite/alias/route corrections after the relevant reconciliation stage. Item overrides trigger a full catalog reindex so IDs, paths, categories and inventory indices stay synchronized.
- Any target that no longer exists, changed hash, moved outside its scope, or already exists for an add produces a stale diagnostic and aborts generation. Override revision and applied counts are recorded in generated outputs. Instructions and the illustrative schema are in `DATA_WORKFLOW.md`.

## Licensing and update boundary

AlecaFrame archive and personal save remain local-only pending permission. The optional `refresh:alecaframe` command accepts a file override, discovers the documented installation path, validates required archive paths and JSON schemas, stages fixed members, hashes the source, writes atomically, is idempotent, preserves last-known-good output and supports validated rollback. Its generated file is ignored under `.local-data/alecaframe/` and is never imported by the public runtime. The public deployment must use permitted source data only. No private endpoint or undocumented retrieval will be used.

The official [AlecaFrame FAQ](https://docs.alecaframe.com/faq.html) says the application is not open-source, and its [About page](https://docs.alecaframe.com/about) reserves rights. The [documentation site](https://docs.alecaframe.com/) is MIT-licensed, which does not establish redistribution rights for the app archive or derived data. Keep the archive, personal save and archive-derived data local-only.

For the public acquisition-route adapter only, the user explicitly confirmed permission to publish derived routes using Overframe, Public Export Plus, and Wiki supplements after the initial auto-review block. Generated manifests retain each route source and dataset provenance. This confirmation does not cover AlecaFrame and is not a blanket license reclassification for unrelated catalogs.

## Migration contract

Store persistence remains schema v2 / persistence version 9 because this milestone keeps the existing exact `items:` and `mods:` IDs and adds no user-state fields. Migration and Progress Pack regressions preserve a component output count and its separate blueprint count, goals, mod/arcane ranks and prerequisite state. Existing Riven, per-mod rank and saved-build formats remain untouched. Exact unambiguous aliases can migrate automatically. Conflicting or semantically ambiguous item counts must remain reviewable; never duplicate ownership across an old output and newly separated blueprint.

## Rejected approaches

- Global suffix insertion/removal or Component-to-Blueprint renaming.
- Display-name-only identity joins or enclosing-item attribution of heterogeneous drop rows.
- Recursive expansion that makes every nested recipe a mandatory default farming strategy.
- Summing duplicate chances from different representations.
- Labeling WFCD-mirrored rows as direct Digital Extremes evidence before source-context comparison.
- Treating missing source rows or inventory sections as verified zero.
- Publishing the local AlecaFrame-derived item/recipe/acquisition catalog before rights are resolved.

## Decision log

- 2026-12-14 — Start from current fetched origin/main in an isolated branch because the original checkout contains extensive uncommitted work.
- 2026-12-14 — Use exact path identity plus explicit recipe edges as the Rhino Prime baseline requires separate part blueprint and output records.
- 2026-12-14 — Local source and personal inventory inspection may inform local validation; only aggregate privacy-safe findings may enter project documentation.
- 2026-12-14 — Treat component-role blueprint evidence as a kind refinement of a collectible component, while retaining its source category tag.
- 2026-12-14 — Do not bump persisted state for M1 because canonical catalog IDs remain unchanged; cover distinct output/blueprint counts through migration and backup tests.
- 2026-12-14 — Delay acquisition-route exact-ID joins to M2; the route reward ID and its mission, vendor, enemy or relic source remain separate entities.
- 2026-12-14 — The user confirmed permission to publish derived acquisition routes from Overframe, Public Export Plus, and Wiki supplements; retain per-source provenance and keep AlecaFrame archive-derived routes local-only.
- 2026-12-14 — Publish the 34k-row structured route index as a gzip public asset loaded on demand, with small static exact-relic and source-ID indexes, after a static 87 MB JSON import exceeded the TypeScript heap.
- 2026-12-14 — Attribute current drop-table evidence to the WFCD snapshot actually consumed. Keep the DE URL as a reference until direct stratified comparison establishes which rows can receive official provenance.
- 2026-12-14 — Official/WFCD samples match for Apollodorus, Caloris, Tolstoj and all Axi A2 refinement reward rows; retain WFCD provenance because the official page is not comprehensive and the sample is bounded.
- 2026-12-14 — Include exact enemy source-record context and row-level rotation fields after the audit showed that repeated labels and flat reward arrays otherwise collide and erase route distinctions.
- 2026-12-14 — Apply source priority to field-level route conflicts; same-priority conflicts remain unknown. The current corpus has no cross-source field conflict resolved by priority, so the branch does not claim that source-priority reconciliation changed a current route value.
- 2026-12-14 — Build shared allocation from public normalized `All.json` recipes plus exact output-blueprint edges and permitted Wiki gaps; keep the AlecaFrame recipe archive local-only.
- 2026-12-14 — Prefer direct acquisition over optional crafting by default. Expose explicit craft detail separately from overlap-first route recommendations.
- 2026-12-14 — Mark sparse stock as unrecorded and keep pending Foundry quantities as a distinct engine input. The current profile model does not expose reliable pending job state.
- 2026-12-14 — Preserve weapon-use alternative recipes as a quantity range and distinguish potential use from active shared-plan demand; do not sum mutually exclusive recipe choices.
- 2026-12-14 — Persist Farming access/spoiler preferences separately from profile progress; leave quest gates as the source of progression truth.
- 2026-12-14 — Keep versioned exact-scope overrides stale-safe; fail refresh rather than silently carrying a correction onto a changed record.
