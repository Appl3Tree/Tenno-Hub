# Acquisition overhaul work status

## Current checkpoint

The overhaul remains in progress. The isolated worktree now uses `codex/acquisition-data-overhaul-current-main`, based on current main `c76cedf4dfbcbff49242c74205b7eb015e7dcf62`. The previous branch `codex/acquisition-data-overhaul` retains the full checkpoint history through `bc161acc`. The original checkout remains untouched. The last committed checkpoint before this batch is 0d9362ff.

The candidate has 24,550 identities, 52,138 routes and 1,876 recipes. The ledger has 10,167 scoped reviews covering 13,068 routes, including 4,132 published mod quantity reviews, 2,505 relic refinement reviews and 442 published item quantity reviews. Four acquisition items are certified, 919 non-item entities have verified dispositions, 4,412 identities are in progress, 19,212 are pending and three are blocked. A scoped review does not certify an item. The latest route snapshot SHA256 is 866ad5db33d320e01b672a984c944c9261eb9e167bedb090df522c9cfc2e75c5.

| Milestone | State |
| --- | --- |
| M0 | In progress. Census and dependency closure exist. Browser performance comparison remains open. |
| M1 | In progress. Source queue has 986 records. Complete family reconciliation remains open. |
| M2 | Open. Full item and source enumeration and field verification remain outstanding. |
| M3 | In progress. Shared availability and relic gates exist. Full consumer verification remains open. |
| M4 | In progress. Shared details and grouped regional methods exist. Broader journeys remain open. |
| M5 | Open. Full regression, independent review, browser comparison and review-ready PR remain outstanding. |

## Resume

Inspect git status and read the goal. Continue the item queue in `scripts/data/acquisition-overhaul/candidate-research-queue.v1.jsonl.gz`. Salvage, Nano Spores, Alloy Plate, Ferrite and Polymer Bundle have source coverage ledgers. The Orokin Cell blueprint is certified. Orokin Cell enemy views and quest boss access have been reconciled. Relic refinement paths, published blueprint/component quantities, 33 landing craft blueprint drops and 390 faction Warframe augment offers and 24 rank-4 weapon augment offers six rank-3 restore blueprint offers and 60 rank-1–5 faction Sigil offers and 28 rank-5 syandana and emote offers and 12 initial Sigil methods and 12 Specter vendor and blueprint methods are indexed and reviewed. Faction rank gates derive from Syndicates state. The vault crosswalk excludes 1,692 unverified legacy mission locations for 17 explicitly vaulted relics. Next investigate rank-two faction relic packs and remaining vendor contexts. The packs have randomized rewards and no matching catalog identity in the pinned offering feed. Verify the applicable reward pool and published odds before representing a pack as a source. Rank-zero initiation is explicitly tracked when needed. First grants and later purchases have separate sources. Preserve evidence and fingerprints. Do not certify an item until its alternatives and access have been checked.

Regenerate with `npx tsx scripts/generate/generateNormalizedAcquisitionRoutes.ts`. Run `npx tsx scripts/auditAcquisitionOverhaul.ts --candidate`, the historical baseline audit and `--current-main` for the pinned current-main comparison. See validation and history records for results and limitations.

## Open gates

The zero-unknown and full-corpus gates remain open. The optimizer comparison is inconclusive. Independent source review, final browser and performance comparisons, and PR delivery remain open. No PR has been opened. No merge or deployment is authorized.
