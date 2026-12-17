# Acquisition overhaul work status

## Current checkpoint

The overhaul remains in progress in the isolated worktree on `codex/acquisition-data-overhaul-current-main`, based on main `c76cedf4dfbcbff49242c74205b7eb015e7dcf62`. The original checkout remains untouched.

The candidate contains 24,550 identities, 51,989 routes and 1,876 recipes. There are 10,215 scoped field reviews covering 13,116 routes, including 4,132 published mod quantity reviews, 2,505 relic refinement reviews, 442 published item quantity reviews and six Arcane quantity reviews. Four acquisition items are certified, 919 non-item entities have verified dispositions, 4,412 identities are in progress, 19,212 are pending and three are blocked. Scoped reviews do not certify items. The latest route snapshot SHA256 is `8a4bc463ff13ab1d4ee4b29072b5fa5bd665318814097f41dd51f488f34f65d2`.

| Milestone | State |
| --- | --- |
| M0 | In progress. Census and dependency closure exist. Browser performance comparison remains open. |
| M1 | In progress. Source queue has 986 records. Complete family reconciliation remains open. |
| M2 | Open. Full item and source enumeration and field verification remain outstanding. |
| M3 | In progress. Shared availability and relic gates exist. Full consumer verification remains open. |
| M4 | In progress. Shared details and grouped regional methods exist. Broader journeys remain open. |
| M5 | Open. Full regression, independent review, browser comparison and review-ready PR remain outstanding. |

## Resume

Inspect git status and read the goal. Continue the item queue in `scripts/data/acquisition-overhaul/candidate-research-queue.v1.jsonl.gz`. Preserve evidence and fingerprints. The latest regional batch adds 36 conditional Earth resource routes for nine documented Frontier variants. The Ferrite coverage migration preserves the previous fingerprint and records the added routes. The Arcane crosswalk removes 191 duplicate mission and enemy projections with exact source, identity, context and official-slot matches. It retains their provenance on the canonical routes. Six further Arcane quantities are scoped to matching official slots. Other acquisition methods remain under review.

The faction batches cover initial and purchased Sigils, syandanas, emotes, Specters, and Aya outcomes. Six individual Syndicate Relic Pack pool investigations remain blocked because the reviewed sources do not establish exact per-relic membership or odds. Do not invent those values. Rank-zero initiation is explicitly tracked.

The source queue still includes 368 pending resource-drop source-missing records and 197 pending resource-label mapping records. Investigate the exact identities and source contexts before adding routes. The regional research ledgers contain leads only. Do not certify an item until its alternative methods and access have been checked.

Regenerate with `npx tsx scripts/generate/generateNormalizedAcquisitionRoutes.ts`. Run `npx tsx scripts/auditAcquisitionOverhaul.ts --candidate`, the historical baseline audit and `--current-main` for the pinned current-main comparison. See validation and history records for results and limitations.

## Open gates

The zero-unknown and full-corpus gates remain open. The optimizer comparison is inconclusive. Independent source review, final browser and performance comparisons, and PR delivery remain open. No PR has been opened. No merge or deployment is authorized.
