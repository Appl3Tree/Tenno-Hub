# Acquisition overhaul work status

## Current checkpoint

The overhaul remains in progress in the isolated worktree on `codex/acquisition-data-overhaul-current-main`, based on main `c76cedf4dfbcbff49242c74205b7eb015e7dcf62`. The original checkout remains untouched.

The candidate contains 24,550 identities, 52,058 routes and 1,876 recipes. There are 10,284 scoped field reviews covering 13,185 routes, including 4,132 published mod quantity reviews, 2,505 relic refinement reviews, 442 published item quantity reviews and six Arcane quantity reviews. Four acquisition items are certified, 919 non-item entities have verified dispositions, 4,426 identities are in progress, 19,198 are pending and three are blocked. Scoped reviews do not certify items. The latest route snapshot SHA256 is `b333b0a8dafc82c00e12bac1381f911a3f5776afa08af404e34518a172ce1e47`.

| Milestone | State |
| --- | --- |
| M0 | In progress. Census and dependency closure exist. Browser performance comparison remains open. |
| M1 | In progress. Source queue has 986 records. Complete family reconciliation remains open. |
| M2 | Open. Full item and source enumeration and field verification remain outstanding. |
| M3 | In progress. Shared availability and relic gates exist. Full consumer verification remains open. |
| M4 | In progress. Shared details and grouped regional methods exist. Broader journeys remain open. |
| M5 | Open. Full regression, independent review, browser comparison and review-ready PR remain outstanding. |

## Resume

Inspect git status and read the goal. The next source-family task is the remaining Void Surplus reward rows. Review exact identities and currency support before adding routes. Continue the item queue in `scripts/data/acquisition-overhaul/candidate-research-queue.v1.jsonl.gz`. Preserve evidence and fingerprints. The latest batch adds the guaranteed Netracell Lanthorn coffer route. The Wiki reports the Lanthorn after the weekly main reward cap. The preceding vendor crosswalk resolves four vendor source gaps. The Vapor Specter rank remains disputed between the initial official notes and current Wiki. The preceding vendor batch adds 12 Grandmother decoration offers with daily randomized token costs. The exact prices remain unverified. The latest regional batch adds 52 conditional Plains of Eidolon resource routes for 13 documented Tusk variants. The Ferrite coverage migrations preserve the previous fingerprints and record the added routes. The prior Frontier batch added 36 Earth routes. The Arcane crosswalk removes 191 duplicate mission and enemy projections with exact source, identity, context and official-slot matches. It retains their provenance on the canonical routes. Six further Arcane quantities are scoped to matching official slots. Other acquisition methods remain under review.

The faction batches cover initial and purchased Sigils, syandanas, emotes, Specters, and Aya outcomes. Six individual Syndicate Relic Pack pool investigations remain blocked because the reviewed sources do not establish exact per-relic membership or odds. Do not invent those values. Rank-zero initiation is explicitly tracked.

The source queue still includes 368 pending resource-drop source-missing records and 197 pending resource-label mapping records. Investigate the exact identities and source contexts before adding routes. The regional research ledgers contain leads only. Do not certify an item until its alternative methods and access have been checked.

Regenerate with `npx tsx scripts/generate/generateNormalizedAcquisitionRoutes.ts`. Run `npx tsx scripts/auditAcquisitionOverhaul.ts --candidate`, the historical baseline audit and `--current-main` for the pinned current-main comparison. See validation and history records for results and limitations.

## Open gates

The zero-unknown and full-corpus gates remain open. The optimizer comparison is inconclusive. Independent source review, final browser and performance comparisons, and PR delivery remain open. No PR has been opened. No merge or deployment is authorized.
