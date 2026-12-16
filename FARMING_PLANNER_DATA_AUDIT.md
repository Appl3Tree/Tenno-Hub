# Farming Planner data audit

## Acceptance scope — December 16

The browser corrections change presentation and allocation consumption only.
The recursive obtainability counts below retain their previous denominators
and evidence. No acquisition routes were added in this acceptance pass.
Owned vaulted relics remain conditional on inventory and do not become
ordinary mission drops. The outstanding catalog limitations remain as
documented in the candidate audit.

## Final candidate audit — December 16

The exact ID recursive audit supports **3,313 / 5,215 candidates (63.53%)**,
up from 3,252 / 5,215 (62.36%). Another 553 require an owned vaulted relic.
The remaining candidates are 110 missing blueprint paths, 11 missing ingredient
paths, 29 unresolved recipes, 1,198 unknown and one currently inaccessible.
The 723 internal, 37 inherent and 23 explicitly unavailable records are
excluded. Unknown eligibility prevents a definitive rate for all legitimate
player items. Supported does not imply unlocked now.

| Category | Total | Supported | Owned vaulted relic |
| --- | ---: | ---: | ---: |
| Warframes | 125 | 89 | 33 |
| Prime Warframes | 53 | 19 | 33 |
| Primary | 223 | 159 | 18 |
| Secondary | 149 | 113 | 17 |
| Melee | 274 | 226 | 24 |
| Sentinels | 17 | 13 | 4 |
| Pets | 67 | 54 | 0 |
| Resources | 257 | 183 | 0 |

Categories overlap. All 70 standalone non Prime Warframes have paths; Helminth
is internal, Orion is an inherent alternate form, and Excalibur Prime is
unavailable. The generated audit contains exact proofs and blocker identities.
Direct coverage rose from 3,023 to 3,035 of 5,998 displayable IDs; routes rose
from 46,513 to 46,588, with 1,829 recipes unchanged. The recursive gain also
includes dependency paths unlocked by the new routes.

Documented families now cover Star Crimzian Blueprint at Suumbaat, Deimos
fish processing for Pustulent Cognitive Nodule and Sporulate Sac, Recaster
processing for Neural Relay, and Dormant Void Angels for Voidplume Pinion.
Waxen Sebum Deposit uses its documented fishing input. Four coolant
contributions during recurring Thermia Fractures award Diluted Thermia,
unlocking the Exploiter Orb input path. Related fish, plants and Exploiter
Orb routes retain their inputs and source evidence.
See `scripts/lib/priorityResourceRoutes.ts` for exact identities and links.

The highest remaining blocker is Orion Scythe Blade Blueprint (4 affected
paths); several vaulted relic or blueprint identities affect three each.
The Thermia correction resolves five previously blocked paths. Its recurring
event availability is distinct from the Exploiter summon availability.

Availability remains incomplete: 27,818 routes have unknown prerequisites,
18,407 partially known and 363 known. Cavalero's documented wares now retain
rank and Standing costs, with the Zariman gate inherited from the source.
Registered Star Chart mission nodes can establish permanent availability;
their progression gates still apply. Unknown is never treated as accessible.
See the generated availability audit for timing and source details.

## Previous audit — historical

## Current recursive audit — functional release candidate

The exact-ID fixed-point audit covers 5,998 displayable records. Of 5,215
candidates, 3,252 (62.36%) have a supported recursive path. Another 553 require
an owned vaulted relic. Remaining candidates include 117 missing blueprint
paths, 53 missing ingredient paths, 29 unresolved recipes, 1,210 unknown and
one currently inaccessible record. The 723 internal, 37 inherent and 23
explicitly unavailable records are excluded. Unknown eligibility prevents a
definitive percentage of all legitimate player-obtainable items. Supported
paths can still be conditional on progression, rotation or event timing.

The previous checkpoint supported 3,181 / 5,217 candidates (60.97%). Two
records were reclassified as internal or inherent, so denominators differ.
Direct coverage increased from 3,013 to 3,023 IDs and routes from 46,450 to
46,513. Recipes remain 1,829. Classification changes are not new routes.

| Category | Total | Supported | Owned vaulted relic required |
| --- | ---: | ---: | ---: |
| Warframes | 125 | 89 | 33 |
| Primary | 223 | 153 | 18 |
| Secondary | 149 | 111 | 17 |
| Melee | 274 | 223 | 24 |
| Sentinels | 17 | 13 | 4 |
| Pets | 67 | 45 | 0 |
| Resources | 257 | 177 | 0 |

Categories overlap. The generated audit contains exact per-ID proofs,
blockers and category counts. Of 72 non-Prime Warframe catalog records, 70
are supported. Helminth is an internal ability record and Orion is the
inherent alternate form of Sirius & Orion. Of 53 Prime records, 19 are
supported, 33 require owned vaulted relics, and Excalibur Prime is unavailable.
No permanent resurgence or trading route is assumed for vaulted relics.

Grandmother exchanges use the documented family-token inputs. Kuva,
Brysko's component missions and Sirius & Orion's quest and Hunhow exchanges
have scoped evidence. Fish processing now covers Spinal Core Section,
Brickie Muon Battery, Tink Dissipator Coil, Dendrite Blastoma, Tubercular Gill
System and Ferment Bladder. Shrine Defense awards Fate Pearls. The exact
Fass Residue inventory path used by Desus Antigen is supported separately
from Wyrm Blood. Blueprint and crafted component identities remain distinct.

Sources include [Update 29](https://www.warframe.com/en/patch-notes/pc/29-0-0),
[Update 37](https://www.warframe.com/en/patch-notes/pc/37-0-0),
[Update 41](https://www.warframe.com/en/patch-notes/pc/41-0-0),
[Update 43](https://www.warframe.com/en/patch-notes/pc/43-0-0),
[Update 45](https://www.warframe.com/en/patch-notes/pc/45-0-0),
[Wiki Fishing](https://wiki.warframe.com/w/Fishing),
[Resources data](https://wiki.warframe.com/w/Module:Resources/data),
[Grandmother](https://wiki.warframe.com/w/Grandmother) and
[Hunhow](https://wiki.warframe.com/w/Hunhow).

The earlier grouping of 5,212 unclassified AlecaFrame records found 238
with no other supported route. Official collisions and unmatched labels
still need source-specific evidence. Those counts precede this correction.
The highest remaining transitive blockers include Star Crimzian Blueprint
(8), Pustulent Cognitive Nodule and Recaster Neural Relay (7 each), then
Voidplume Pinion, Waxen Sebum Deposit and Sporulate Sac (6 each).
These are catalog paths, not observed player goals.

There are 27,818 unknown, 18,381 partially known and 314 known route
prerequisite records. Missing gates remain unknown.

## Previous checkpoint — December 16 (historical)

`npm run audit:farming-obtainability` produces the deterministic exact-ID report
in `src/data/_generated/farming-obtainability-audit.v1.auto.json`. It follows
all recipe and acquisition inputs, including reusable blueprints and alternatives.
Cycles and missing identities remain unresolved. The report lists blockers and
category counts for each item.

Of 5,998 displayable IDs, 722 are internal, 36 inherent and 23 explicitly
unavailable. Of 5,217 candidates, 3,181 (60.97%) have a complete supported
dependency path without requiring an owned vaulted relic. This is a candidate
rate. Unknown eligibility prevents a definitive percentage of all legitimate
items. Another 553 require an owned vaulted relic. The remaining statuses are
121 missing blueprint, 110 missing ingredient, 29 unresolved recipe, 1,222
unknown and one currently inaccessible. Supported paths include event and
rotation cases and unknown timing or access. Proof of a source does not
establish current player access.

Production contains 46,450 routes and 1,829 recipes. Direct coverage is
3,013 IDs versus 2,958 at 83eeacb7, an increase of 55. The separate recursive
measure includes crafting paths. Legacy gaps comprise 47 unclassified
blueprints, one other blueprint, 612 hints without exact routes and 562 IDs
without evidence. Classification changes are tracked separately from new routes.

Grendel's component blueprints use the three specific locator missions. Official
addition IDs include the reward identity, preventing different rewards in one
mission context from colliding. The individual Entrati Lanthorn is resolved
against the exact [resource identity](https://wiki.warframe.com/w/Module:Resources/data)
and kept separate from its bundle. [Voidplume Quill](https://wiki.warframe.com/w/Voidplume_Quill)
and [fish processing](https://wiki.warframe.com/w/Fishing) now have supported
paths. Fortuna warm-weather fish retain their weather restrictions. The largest
remaining blocker is Grandmother Token, affecting 10 transitive IDs, followed
by several resources at 9 each. These are catalog dependencies, not counts of
actual player goals.

The 5,212 unclassified AlecaFrame rows have canonical reward identities.
Another route covers the reward in 4,974 cases. The remaining 238 have no
other source. Location groups include 1,624 qualified labels, 1,356 plain labels,
893 comma-delimited activities and 663 bounty or open-world activities.
The source-family report retains examples and exact route IDs for review.

The official report records 5,131 ambiguous reward identities, 4,283 unmapped
labels and 1,252 missing source routes before the final additions. It adds 306
routes and resolves 310 rows. Duplicate mod ranks and generic regional labels
still need source-specific evidence. The report retains conflicting contexts and
unregistered sources for review. It does not infer a source from an ambiguous
name or fabricate drop rates.

## Earlier audit: source and blueprint reconciliation

The same 5,998 displayable IDs yield 2,958 direct, 979 craftable only,
722 internal, 36 inherent, 23 explicitly unavailable and 1,280 unresolved.
Compared with commit `87778893` (2,872 direct and 1,445 unresolved), this
adds 86 direct IDs and removes 165 unresolved IDs. Of those removals, 80 are
internal ability records, not new acquisition routes; one former craftable-only
ID now has a direct route. Categories are exclusive; source-kind counts overlap.
Production contains 42,326 routes and 1,829 recipes. The approved AlecaFrame
snapshot and personal-data boundary remain unchanged.

The remaining unresolved IDs comprise 664 legacy hints without exact routes,
565 without source evidence, 50 unclassified blueprints and one other blueprint.
Blueprint diagnostics group 11 ambiguous names,
3 names not ending in Blueprint, 14 same-name unresolved records, 10 same-name
records with another direct route and 12 unlinked blueprints. These are review
groups, not proof of internal status or equivalence. The report retains IDs.

The 80 ability override records have exact `resultItemType` values pointing to
ability definitions, no acquisition route and no crafting input or output use.
The report retains each result path. The [official Helminth description](https://www.warframe.com/en/patch-notes/switch/29-0-0)
explains ability unlocks through subsuming and progression. This is a record
classification, not a newly discovered blueprint acquisition method.

Ten exact Market blueprint variants for Cipher and small squad restores now
retain their distinct 1x or 10x outputs and 500 or 250,000 Credit prices.
The [Market listings](https://wiki.warframe.com/w/Market) and individual item
pages support the prices; the catalog result paths distinguish the variants.
The 100x research variants are not assigned the Market route.

Grendel's three generic component names remain unresolved. The [Grendel page](https://wiki.warframe.com/w/Grendel)
describes distinct locator missions and the [Arbitration shop](https://wiki.warframe.com/w/Arbitrations)
lists the locators. The current source catalog has no matching locator mission
sources, so the component IDs have not been assigned a generic mission route.

Nightwave alternate helmet listings now use exact identities and 35 Cred
costs. For the documented legacy conversion/statless pairs, only the statless
blueprint receives the rotating offer. See the [offerings](https://wiki.warframe.com/w/Nightwave/Offerings)
and [legacy helmet explanation](https://wiki.warframe.com/w/Arcane_Helmet).
This resolves 27 blueprint IDs beyond the preceding targeted checkpoint.

Of 16,531 initially unclassified eligible AlecaFrame rows, 11,319 now map
to exact source families and 5,212 remain diagnostic. Official reconciliation
checks 44,169 rows: 33,141 match before additions, 75 added routes cover 105
more rows, and 10,923 remain. Residual groups: 5,142 ambiguous identities,
4,283 unmapped labels, 1,252 missing source routes, 283 conflicting rows,
130 context mismatches, 10 unregistered sources and 8 missing reward routes.
The stricter context matching is not directly comparable to the older match count.
Absence from the official tables does not establish unavailability.

The availability audit counts 14,790 routes with inherited gates: 145 have
known prerequisites, 15,239 partial and 26,942 unknown. Availability is 5,980
permanent, 18,428 vaulted, 1,173 event limited, 385 rotational, 23 retired,
1 currently inaccessible and 16,336 unknown. Source gates establish necessary
conditions only; they do not establish complete access.

## Earlier approved production contribution (historical)

The maintainer confirmed written permission to publish AlecaFrame-derived global
data in Tenno-Hub. The approved normalized snapshot contains 20,260 identities,
1,326 recipes and 61,172 candidate routes. Its checksum and archive fingerprint
are recorded in the adjacent metadata file. No personal inventory or raw
archive is included.

Using the same 5,998 displayable inventory IDs, the original implementation had
4,460 unverified source hints, the previous public implementation covered 2,676
direct IDs, and the reconciled production model covers 2,872. The current
classification contains 980 craftable-only, 36 inherent, 642 internal, 23
explicitly unavailable and 1,445 unresolved IDs. These classes are exclusive.
Category and source-kind totals overlap.
The generated gap report lists each remaining non-direct item and its cause.
Source-kind counts are distinct items per kind.

The generator resolves verified region, node, mode and event syntax for
AlecaFrame mission locations. It withholds unclassified locations from
actionable routes. The reconciliation report records their labels and sample
route IDs for investigation. The official snapshot contains 44,169 parsed rows.
Reconciliation matches 33,532, corrects 1,376 routes and adds 10. It reports
10,628 unmatched rows, 9 ambiguous rows and 143 conflicting official contexts.
Unmatched official rows do not establish unavailability.

The deterministic gap report splits unresolved IDs into 678 legacy hints
without an exact route, 577 without source evidence, 169 unclassified
blueprints, 20 recipe inputs and one other blueprint without a source.
The production model has 41,851 routes and 1,829 recipes. It withholds 12,926
unclassified AlecaFrame candidate routes and retains their diagnostic labels.
It also excludes 12,225 refined or invalid relic-location rows. Locations for
intact relics do not establish acquisition routes for their refined variants.
This correction removed 7,668 invalid published routes.
Exact named vendor and rank labels resolve 431 additional candidate rows to
existing Conclave, Holdfasts and Simaris sources. The resulting production
routes retain the named rank where the source identity establishes it.
Four same-name syndicate ten-pack blueprints are distinguished from Clan
research hundred-pack blueprints by scoped, versioned identity overrides.
Explicit vendor rank listings also retain tracked syndicate milestones.
The generated reports contain category, source-kind and root-cause details.
Exact blueprint paths establish correspondence between two StoreItems inventory
wrappers and their underlying recipe identities. Six routes retain the original
source evidence and add the wrapper identity citation. An additional official
flat-table reward uses an existing unambiguous source and rotation.
The pinned Wiki Circuit table resolves 45 adapter identities and supplies 45
weekly Circuit routes plus 45 Cavalero purchase alternatives at 120 Platinum.
The similarly named blueprint records remain unresolved.
Exact source labels also resolve Deimos vault and Cetus Plague Star bounty
contexts, retaining their tier and rotation.

Exact Overframe research ingredient fields identify 146 Clan research records.
The generator adds 137 previously uncovered displayable IDs and retains the
remaining nine records alongside their existing sources. Generic research is
used when the Lotus path does not identify a specific lab. Research ingredients
are not treated as personal purchase costs.

The generated availability audit counts 9,324 permanent, 18,428 vaulted,
973 event-limited, 285 rotational, 23 retired and 12,818 unknown routes.
It identifies 14,997 partially known prerequisite lists and 26,854 unknown lists.
The audit uses explicit route restrictions and existing source and relic
availability. Live World State is excluded.

## Historical checkpoints

The following measurements include the superseded browser-local experiment.

## Current reconciliation checkpoint

- The same 5,998 displayable IDs are used throughout. The original implementation has 4,458 IDs with unverified source hints; it has no structured direct-route evidence. The current report classifies 2,676 direct, 582 craftable only, 36 inherent, 49 internal, 12 explicitly unavailable and 2,643 unresolved. Hardcoded mission keys and the exact 1999 quest base key remain in the denominator as internal. Local enrichment has 2,684 classified direct IDs after exact mission matching, adding eight covered IDs. Counting all noncrafting routes, including one inherent item, gives 2,677 public and 2,685 enriched.
- `src/data/_generated/farming-acquisition-gaps.v1.auto.json` lists each non-direct item, its categories, recipe relationships and legacy hints. Category totals overlap. `scripts/data/officialDropGaps.v1.json` records source, reward and context mismatches or ambiguous candidates.
- The 2,643 unresolved items split into 1,493 with legacy hints but no exact route, 951 without source evidence, 175 unclassified blueprints, 23 recipe inputs without sources and one blueprint without a source. Official gap reasons include 8,174 unmapped labels, 1,981 unmapped sources, 414 context mismatches, 641 multiple candidates and 58 conflicting table contexts.
- Official reconciliation parsed 44,169 rows: 32,959 matched rows, 10,569 unmatched and 641 ambiguous. It corrected 1,927 unique routes and added 59 mission routes with exact canonical names and established source contexts. The 58 conflicting contexts are withheld from changes; matched row counts include those contexts. Duplicate enemy table views are reconciled only when their shared table key and remaining context agree. Absence is not evidence of unavailability.
- Local validation: 20,260 items, 1,326 recipes, 61,172 routes, 830 relic tables and zero blocking integrity errors. The local archive and save never enter the public artifacts. The browser uses a local Worker and IndexedDB when the user selects the archive.

Earlier sections below describe historical checkpoints and may refer to older counts or local-only command outputs.

Updated: 2026-12-14
M0 baseline: `fd9ed14507fffdf05e1a8122ea4a36a42b3db426`; current branch base: `origin/main` at `e6dff85cee677fa33dfbfac6fd1a67cd09856cce`.

## Source archive and integrity

The local archive listing contains 76 entries (71 files, 5 directories); no absolute, drive-qualified or parent-traversal paths and no duplicate paths were found. All 34 JSON documents parsed. The two known non-strict documents were handled only by their specific adapters: custom/shards.json has a trailing comma and custom/solNodes.json has two leading comment lines. No arbitrary input repair was used. No archive files were copied into the worktree.

The archive contains 25 category arrays with 20,105 unique category paths, 16,771 keys in `custom/basic.json`'s `items` map (16,767 exact Lotus paths and four non-Lotus keys), and 793 root recipes. The category path sets have no duplicate IDs. Category acquisition arrays contain 70,783 rows across 4,459 records and 5,656 distinct location strings. Of those rows, 20,033 have a `uniqueName` property, 19,076 values are nonempty, and none equals the enclosing record path. Rows are heterogeneous evidence: type is a reward label; the containing record need not be the reward; `uniqueName` may be a source identity. They cannot be attached wholesale to the containing item.

The recursive craft graph has 14,657 node occurrences and 3,266 distinct paths. It contains 1,326 distinct outputs with children, including 533 nested outputs missing as top-level recipe roots. There are 472 role-1 nested blueprint paths absent from both the basic map and category arrays. The observed role counts are 793 role-0 root blueprints, 2,295 role-1 nested blueprints, and 10,776 role-2 dependency nodes (2,295 with children and 8,481 without). Maximum nesting depth is four edges. The supplied trees have no ancestor cycles or nonpositive counts. The union of basic metadata, category identities and crafting graph paths is 20,595. Batch yields include values other than one and repeated ingredient rows occur; role is positional evidence, not a global item type.

The relic archive contains 3,368 records and 20,168 reward rows, with 16,300 location rows. It contains 618 distinct reward paths; 159 are absent from basic and category metadata, while 607 occur in the crafting graph. There are seven empty placeholders and one Requiem Eterna distribution totaling 76%. Refinement, base relic, relic acquisition and reward table must remain separate concepts. Snapshot vaulted fields are not current availability and do not prevent opening an owned relic.

The local-only M1 normalizer produces 20,260 exact-path item identities and 1,326 recipes (793 root and 533 nested), with zero normalization or integrity warnings. It reads all 25 category arrays, includes the 23 collectible item arrays, and parses but keeps the Node and Quests activity arrays out of the collectible item table. The resulting file remains ignored under `.local-data/alecaframe/`. A post-rebase refresh returned `unchanged` with the same counts and archive hash. The four non-Lotus keys in `custom/basic.json` are excluded from item identity.

## Milestone 2 acquisition coverage

The public normalized route generator considers 55,840 source reward rows from 19 WFCD drop-data tables and the Wiki syndicate supplement. The current exact identity index also includes WFCD `All.json`; it resolves 42,246 rows, leaves 4,893 labels unmatched and 8,701 ambiguous, and never attaches a multi-ID label arbitrarily. Compared with the first M2 pass, 7,581 more source rows resolve, 7,860 fewer are unmatched, and 279 additional rows are correctly recognized as ambiguous after the exact catalog identity set expands. Exact-context reconciliation removes 510 duplicate rows while preserving evidence and retains 68 same-priority probability disagreements as unknown. It adds 581 Overframe routes from explicit visible Market prices and 429 non-duplicate exact routes from maintainer item/source mappings. The runtime snapshot contains 42,746 routes for 4,533 distinct exact reward IDs overall; 2,697 are in the 5,998-item displayable inventory set and 1,836 are valid non-displayable blueprint/intermediate targets.

Coverage after reconciliation:

| Dimension | Counts |
| --- | --- |
| Source kind | 20,124 relic; 10,046 mission; 9,385 enemy; 2,085 vendor; 581 Market; 142 event; 83 invasion; 58 quest; 53 clan; 36 Nightwave; 11 Circuit; 142 other |
| Chance | 31,230 known; 8,395 conditional; 3,121 unknown |
| Cost | 2,538 known; 24,846 none; 35 partially known; 15,327 unknown |
| Prerequisites | 42,360 unknown; 386 partially known |
| Live availability | 42,723 unknown; 23 retired; none verified temporarily unavailable |
| Exact relic reward identities | 5,037 intact-relic source/label/ID triples |
| Source lookup | 2,944 source IDs across 4,533 exact reward IDs |

Displayable-category coverage, exact source family counts, reward-label diagnostics, provenance and the before/after delta are persisted in `src/data/_generated/acquisition-route-audit.v2.auto.json` (76 catalog categories). For example, routed displayable counts include Components 1,201/1,936; Misc 299/1,320; Resources 128/257; blueprints 214/565; Primary 111/223; Melee 141/274; Gear 105/184; and unclassified 368/444. Category labels retain upstream case/taxonomy variants and can overlap, so do not sum category rows as if disjoint. The exact displayable-set intersection is 2,697 items with routes and 3,301 without. Within that no-route set, 7 items have explicit unavailable evidence, 3,294 remain unclassified gaps and none are internal-only. Across the full catalog, 14 items have explicit unavailable evidence and 4 are internal-only; these internal identities currently have routes. The route reward set also contains 1,836 exact IDs outside the displayable inventory set, mainly valid blueprint/intermediate rewards. The latest compressed runtime asset is 6,276,683 bytes; the full route schema is validated before gzip serialization and fetched only when structured routes are requested. The exact-relic identity index is 569,240 bytes and the compact source index is 500,171 bytes. Source manifests include hashes and observed dates: WFCD drop rows 2026-12-12, WFCD item aliases including `All.json` 2026-12-13, Overframe 2026-04-17, Public Export Plus 2026-12-09, maintainer mappings 2026-12-14, and the DE reference checked 2026-12-14. Adding `All.json` also gives exact-path regression coverage for Ticor Plate and Ayatan Amber Star; these IDs were previously missing because the route resolver indexed only the mod/arcane arrays.

The source-family diagnostic review classifies the largest unresolved groups without creating synthetic item identities:

| Source family | Largest unresolved labels | Treatment |
| --- | --- | --- |
| Mission and bounty reward tables | Endo quantities, Credits caches, common mods | Currency payouts have no reward-currency target in the item-only route schema; duplicate mod labels remain ambiguous until an exact mod path is present. |
| Enemy mod tables (`modLocations` / `enemyModTables`) | Endo quantities; Infected Clip, Fury, No Return and other repeated mod names | Endo is not a catalog item. Several same-name mod paths are separate identities, so source labels stay unassigned. |
| Resource-by-avatar | `Region Resource` (811 rows), then Isos and Steel Essence collisions | `Region Resource` is a generic source placeholder, not a reward identity. Exact named resources resolve when the expanded catalog supplies one identity. |
| Relic tables | `1200X Kuva` (16 rows) | Kuva is a currency-like reward and remains outside item routes; intact relic identity and exact item rewards remain separate. |
| Vendor / syndicate rows | Unmatched seller-annotated blueprints/caches; trophy blueprint collisions | A parenthesized seller suffix is used only when the exact unannotated label resolves uniquely, and is retained as context. Boot Trophy Blueprint remains ambiguous because multiple exact catalog paths share the label and source rows do not distinguish them. Vendor price remains unknown when the row has no supported currency amount. |
| Landing craft / blueprint locations | Mantis, Scimitar and Parallax part blueprint labels; Brakk/Detron collisions | No global suffix or display-name guessing is used; missing exact identities and collisions remain in the report for source-specific review. |
| Sortie, transient, and special event tables | Riven class labels, boosters, Kuva/Credits/Endo quantities | Class-wide and currency rewards do not resolve to one exact catalog item, so they are not converted into arbitrary item routes. |

These are representative top labels from each dataset's generated diagnostics, not a claim that every remaining row has an individually authoritative resolution. Explicit market prices and exact maintainer mappings now provide structured Market, clan, quest, Nightwave, event, invasion and retired-source routes where the checked-in records identify both item and source. The older source string index is not treated as full route parity; broad family guesses, generic crafting entries and internal placeholders remain excluded. Trading is unsupported because there is no checked-in exact trade listing/price source. M2's normalized route and gap-reporting pipeline is complete; the 4,893 unmatched labels, 8,701 ambiguous labels, 3,294 unclassified displayable no-route items, and unsupported trade source remain explicit data gaps for future evidence-backed refreshes.

The local AlecaFrame-only replay produced 20,260 exact-path items, 1,326 recipes and 61,172 local-only routes with zero blocking integrity issues. It accepted 31,573 category-drop routes from `drops[].type` plus exact-path relic reward/location routes; semantic matching between category rows and `Relics.json` removed 6,869 duplicate representations without summing chances. The refresh reported 19,332 ambiguous reward labels and 18,918 unmatched labels; these remain diagnostics. Category-drop probabilities stay unknown because AlecaFrame does not document their roll units. Exact `Relics.json` reward chances are retained as table-slot percentages. The refresh reported 38,250 warnings, all unresolved/ambiguous label counts, and did not expose the cache or personal inventory. Its output remains ignored under `.local-data/alecaframe/`.

WFCD route records are attributed to the actual WFCD drop-data snapshot in use. A bounded direct comparison now checks four source contexts against the current [Digital Extremes drop tables](https://www.warframe.com/droptables): Apollodorus rotation B/C Lith P10 (7.69% / 11.06%), Caloris rotation B/C Specter blueprints (100% / 100%), Tolstoj's Seer blueprint/barrel/receiver (38.72% / 38.72% / 22.56%), and all four Axi A2 refinement reward tables. These samples match the checked-in WFCD rows. The official page says it may not be comprehensive and can lag updates, so these checks do not establish mirror-wide parity. The [Wiki Drop Tables overview](https://wiki.warframe.com/w/Drop_Tables) and its [drop-table data notes](https://wiki.warframe.com/w/Module%3ADropTables/data) distinguish the official repository from the Wiki's maintained table data. M2 therefore does not mark WFCD or Wiki rows as official-verified, and no route is labeled retired solely because a row is absent from the incomplete table.

The source-family audit also found two context-loss bugs. The adapter combined distinct enemy table records with the same display name and discarded `rotation` values carried on flat reward rows. It now retains exact record IDs in table context and reads row-level rotations; unresolved probability disagreements fell from 214 to 68 in the current full-identity pass without dropping evidence. Source kinds distinguish Circuit, event and invasion routes from ordinary missions. `modLocations` reward aliases are restricted to the Mods catalog namespace; other ambiguous labels remain unassigned. Field-level priority selects the highest-priority evidence, but the current corpus has zero cross-priority conflicts resolved; all 68 remaining probability disagreements share a highest-priority source and stay unknown.

## Current repository data path

- Item identities are assembled in src/domain/catalog/loadFullCatalog.ts from generated WFCD identities, Overframe, Public Export Plus and legacy supplements. Existing canonical IDs are strings such as items:<exact Lotus path>.
- The public recipe snapshot comes from normalized WFCD `All.json`; `src/domain/logic/sharedRequirementCatalog.ts` joins output products to exact blueprint edges from `itemRequirements.ts` and fills validated nested gaps from the Wiki blueprint catalog. It no longer relies on the old family-specific output recipe walk for the planner. AlecaFrame graph normalization is local-only and is not loaded into the public runtime.
- Legacy acquisition remains assembled from numerous family adapters in src/catalog/items/itemAcquisition.ts and buildAcquisitionIndex.ts. The new route model merges a compact source-ID index into source lookup and exposes the full compressed route schema through an on-demand loader. A component-craftability fallback still infers crafting from other component evidence rather than requiring an explicit recipe.
- `sharedRequirementEngine.ts` now allocates exact inventory once across active goals and intermediates; Requirements/Farming and Goals consume it through `requirementEngine.ts`. Direct acquisition remains the default where an optional recipe exists.
- Item detail/Crafting Trees consume the same planner with an explicit craft preference. Inventory reverse weapon-use and active-goal reservation tags use normalized exact recipe identities and preserve mutually exclusive recipe quantities as ranges.
- Relic Planner filters the same shared allocation ledger to exact intact reward IDs, and receives the derived completed prerequisite map used by Inventory and Requirements. Display-name matching is not used to satisfy a reward.
- Inventory/profile state still separates physical counts from mastery. Missing sparse keys are marked unrecorded by the shared plan; `pendingCrafts` is modeled by the engine but no reliable pending Foundry field is currently imported or persisted.
- Farming Planner preferences are persisted separately from profile progress at `tnh.farmingPlanner.preferences.v1`, defaulting to Prioritize accessible with spoiler protection enabled. Accessible only, Prioritize accessible and Ignore prerequisites affect route ordering/visibility without changing prerequisite state. Spoiler protection gates Tau and Duviri chart/route details until the existing quest prerequisites are complete.
- Maintainer corrections use `scripts/data/farmingPlannerOverrides.v1.json`, a versioned exact-scope add/remove/replace schema for item, alias, recipe, source, prerequisite and route records. Replace/remove require an expected pre-change SHA-256; stale hashes, targets or scope halt generation. The current configured override set is empty. See `DATA_WORKFLOW.md`.
- Normalized route loading handles browser-decoded HTTP `Content-Encoding` responses and raw gzip bytes, then validates the decoded schema.
- `DATA_WORKFLOW.md` refreshes public WFCD/Public Export inputs and generated snapshots. The optional local AlecaFrame command has validated staging, idempotence and rollback; it does not alter public data refresh.

## Deterministic Rhino Prime baseline reproduction

Reproduction used a synthetic active item goal with catalog ID items:/Lotus/Powersuits/Rhino/RhinoPrime and quantity one, empty inventory, plus the baseline runtime APIs. No user profile was used.

Observed baseline output before M2:

1. Rhino Prime correctly points to its main blueprint.
2. The main blueprint points to the Neuroptics, Chassis and Systems output paths and Orokin Cells.
3. Each part output expands directly into resource requirements. The explicit nested part blueprint paths exist only as path-labeled catalog records with empty requirements; they are not connected to their outputs.
4. `buildRelicGoalItemNames` produced names rather than exact part-blueprint IDs; `scoreRelicsForItems` then used display names and missed those nested relic rewards.

Expected behavior: the graph keeps each part output and its exact nested blueprint as separate identities, links them by an explicit recipe relation, attaches relic rewards to the exact blueprint reward IDs, and returns the outstanding blueprint/part quantities from the same inventory-aware plan. Optional resource recipes must not be mistaken for required farming steps.

Milestone 1 passes positive graph assertions for the main and all three nested part blueprint identities, including a WeaponParts case proven by exact `resultItemType`. M2 attaches the Rhino Prime Neuroptics, Chassis and Systems rewards to those exact blueprint IDs. M3's exact-ID shared plan now retains those part blueprint nodes, allocates owned parts once, and feeds the same outstanding exact reward IDs to Relic Planner. The synthetic Rhino Prime graph, source, relic, shared-plan and exact ID regressions pass. The local AlecaFrame archive is not used in the public plan.

The M3 engine also verifies that an owned output suppresses its recipe descendants, an owned reusable blueprint satisfies only that blueprint, direct acquisition is preferred over an optional recipe, a craft preference expands the exact recipe, known batch surplus can feed a later goal, and two Aklex Lex inputs aggregate to two. The planner emits a trace and explicit unknown/locked/unavailable states. Its tiny exact-choice oracle passes. These tests do not yet establish global optimality or real Foundry-job awareness.

## Local inventory compatibility check

The installed personal save was passed through the existing decryption and production catalog matcher in memory. It is importable but incomplete, with zero hard parser issues, 33 warnings and 15 unresolved identity records. Section statuses were counted in memory: 30 imported, 9 partial, 57 excluded and 1 unclassified. These are aggregate coverage metrics only; no section names, record paths, owned quantities, ranks, player identifiers or fingerprints are included. The current unresolved count differs from the earlier handoff's count, so that handoff value is not current. Recipes and equipment remain separate sections; pending jobs and progression are not inventory.

## Caveats and next audit work

- Extend the bounded official/WFCD comparison across the remaining source families and compare matching AlecaFrame/Wiki contexts locally. Do not upgrade WFCD provenance globally based on the currently matched sample contexts.
- Review the remaining 4,893 unmatched and 8,701 ambiguous public reward labels; add only evidence-backed source-aware aliases or exact paths. Do not shrink catalog denominators to hide missing or internal records. Add currency reward targets only if the route schema and consumers can represent them without disguising currencies as items.
- M3 completed the shared allocator; M4 now makes overlap-first planning, goal attribution, source explanations, access/spoiler controls and source-family separation available across Farming and Relic Planner. M5 browser and bounded data checks pass, but the full suite remains inconclusive after a Tau fixture mismatch, a flaky world-state snapshot-order failure and an interrupted optimizer-heavy shard. Current acceptance details are in `FARMING_PLANNER_VALIDATION.md`.
- Archive aggregate counts above are audit metadata, not a redistributed runtime dataset. The [AlecaFrame FAQ](https://docs.alecaframe.com/faq.html) says the application is not open-source and its [About page](https://docs.alecaframe.com/about) reserves rights. On 2026-12-14 the user explicitly confirmed permission to publish derived routes from Overframe, Public Export Plus and Wiki supplements. That confirmation does not cover AlecaFrame; keep the archive, personal save and AlecaFrame-derived dataset local-only.
