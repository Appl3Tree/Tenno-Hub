# Acquisition overhaul work status

## Current checkpoint

The overhaul remains in progress on `codex/acquisition-data-overhaul-current-main`, based on `c76cedf4dfbcbff49242c74205b7eb015e7dcf62`. Work is isolated from the original checkout. The preceding validated commit is `66162809`.

The candidate contains 24,550 identities, 52,056 routes and 1,876 recipes. There are 10,294 scoped field reviews covering 13,195 routes. Four acquisition items are certified and 919 non-item entities have verified dispositions. Another 4,431 identities are in progress, 19,193 pending and three blocked. Scoped reviews do not certify items. The compressed route snapshot SHA256 is `d9d3acd24240637bdebf9d56f66296b227deb9d7b08c7661d84c4f5c29812288`.

| Milestone | State |
| --- | --- |
| M0 | In progress. Census and dependency closure exist. Browser performance comparison remains open. |
| M1 | In progress. The source queue has 967 records, including 705 pending, 237 in progress, 13 blocked and 12 verified. |
| M2 | Open. Most item completeness reviews and field verification remain outstanding. |
| M3 | In progress. Shared availability and relic gates exist. Full consumer verification remains open. |
| M4 | In progress. Shared details, grouped regional methods and the Void Surplus reward table exist. Broader journeys remain open. |
| M5 | Open. Full regression, independent review, browser comparison and review-ready PR remain outstanding. |

## Resume

Inspect git status and read the goal. Next investigate the Solaris United first-completion and subsequent-completion Profit-Taker bounty rows in the official source queue. The exact source labels are `data:bounty/solaris/first-completion` and `data:bounty/solaris/subsequent-completions`. Reconcile their phase identities against current official rows and the Warframe Wiki Heist tables before adding routes. Check existing phase-specific routes to avoid duplicating rewards. Continue the exact-ID item queue after the source family.

The latest batch corrects Void Surplus vendor rewards, the paid Endo payout, and the independent escalating Signa roll. Six Orokin blueprint StoreItems projections were consolidated with an evidence crosswalk. Five timed booster identities remain blocked because the pinned catalog does not identify the 24-hour variants. Their published table facts are visible in the source details. Six individual Syndicate Relic Pack pools remain blocked. Grandmother decoration prices and the disputed Vapor Specter rank remain partially documented.

Regenerate with `npx tsx scripts/generate/generateNormalizedAcquisitionRoutes.ts`. Run `npx tsx scripts/auditAcquisitionOverhaul.ts --candidate`, the historical baseline audit and `--current-main` comparison. See validation and history for results. Preserve evidence and fingerprints. Do not certify an item until its alternative methods have been checked.

## Open gates

The zero-unknown and full-corpus gates remain open. The optimizer comparison is inconclusive. Independent source review, final browser and performance comparisons, and PR delivery remain open. No PR has been opened. No merge or deployment is authorized.
