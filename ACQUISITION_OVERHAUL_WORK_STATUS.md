# Acquisition overhaul work status

## Current checkpoint

The overhaul remains in progress. The isolated worktree now uses `codex/acquisition-data-overhaul-current-main`, based on current main `c76cedf4dfbcbff49242c74205b7eb015e7dcf62`. The previous branch `codex/acquisition-data-overhaul` retains the full checkpoint history through `bc161acc`. The original checkout remains untouched.

The candidate has 24,550 identities, 52,130 routes and 1,876 recipes. The ledger has 10,055 scoped reviews covering 12,956 routes, including 4,132 published mod quantity reviews, 2,505 relic refinement reviews and 442 published item quantity reviews. Four acquisition items are certified, 919 non-item entities have verified dispositions, 4,306 identities are in progress, 19,318 are pending and three are blocked. A scoped review does not certify an item. The latest route snapshot SHA256 is 8ed5cabfaffd498c7579079a897399933e4b48a939766b8160892e4b466c1c66.

| Milestone | State |
| --- | --- |
| M0 | In progress. Census and dependency closure exist. Browser performance comparison remains open. |
| M1 | In progress. Source queue has 986 records. Complete family reconciliation remains open. |
| M2 | Open. Full item and source enumeration and field verification remain outstanding. |
| M3 | In progress. Shared availability and relic gates exist. Full consumer verification remains open. |
| M4 | In progress. Shared details and grouped regional methods exist. Broader journeys remain open. |
| M5 | Open. Full regression, independent review, browser comparison and review-ready PR remain outstanding. |

## Resume

Inspect git status and read the goal. Continue the item queue in `scripts/data/acquisition-overhaul/candidate-research-queue.v1.jsonl.gz`. Salvage, Nano Spores, Alloy Plate, Ferrite and Polymer Bundle have source coverage ledgers. The Orokin Cell blueprint is certified. Orokin Cell enemy views and quest boss access have been reconciled. Relic refinement paths, published blueprint/component quantities, 33 landing craft blueprint drops and 390 faction Warframe augment offers and 24 rank-4 weapon augment offers and six rank-3 restore blueprint offers are indexed and reviewed. Faction rank gates derive from Syndicates state. The vault crosswalk excludes 1,692 unverified legacy mission locations for 17 explicitly vaulted relics. Next examine rank-2 faction relic packs and remaining vendor contexts against the pinned syndicate data and Wiki rank rules. Preserve evidence and fingerprints. Do not certify an item until its alternatives and access have been checked.

Regenerate with `npx tsx scripts/generate/generateNormalizedAcquisitionRoutes.ts`. Run `npx tsx scripts/auditAcquisitionOverhaul.ts --candidate`, the historical baseline audit and `--current-main` for the pinned current-main comparison. See validation and history records for results and limitations.

## Open gates

The zero-unknown and full-corpus gates remain open. The optimizer comparison is inconclusive. Independent source review, final browser and performance comparisons, and PR delivery remain open. No PR has been opened. No merge or deployment is authorized.
