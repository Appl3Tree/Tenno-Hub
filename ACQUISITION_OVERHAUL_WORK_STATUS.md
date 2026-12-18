# Acquisition overhaul work status

## Current checkpoint

The overhaul remains in progress on `codex/acquisition-data-overhaul-current-main`, based on `c76cedf4dfbcbff49242c74205b7eb015e7dcf62`. Work is isolated from the original checkout. The preceding validated commit is `30b9f699`.

The candidate contains 24,550 identities, 52,022 routes and 1,876 recipes. There are 10,387 scoped field reviews covering 13,293 routes. Four acquisition items are certified and 919 non-item entities have verified dispositions. Another 4,449 identities are in progress, 19,175 pending and three blocked. Scoped reviews do not certify items. The compressed route snapshot SHA256 is `48c3c34481e427ba24c707c548c38a460ba403edbfaeb04280acfd90e755bd26`; the uncompressed audit SHA256 is `53650a856e8c3707ab0ee26aa5982a69befbc9123450dcd76219c5e85e9e1395`.

| Milestone | State |
| --- | --- |
| M0 | In progress. Census and dependency closure exist. Browser performance comparison remains open. |
| M1 | In progress. The source queue has 915 records, including 653 pending, 237 in progress, 13 blocked and 12 verified. |
| M2 | Open. Most item completeness reviews and field verification remain outstanding. |
| M3 | In progress. Shared availability and relic gates exist. Full consumer verification remains open. |
| M4 | In progress. Shared details, grouped regional methods and the Void Surplus reward table exist. Broader journeys remain open. |
| M5 | Open. Full regression, independent review, browser comparison and review-ready PR remain outstanding. |

## Resume

Inspect git status and read the goal. Continue the pending source queue, beginning with The Icebind frozen chests and crested frozen chests, then the exact-ID item queue. The Galleon of Ghouls historical alerts and current Ghoul drops are reconciled. Review remaining conflicting or incomplete source tables against their authoritative context before assigning routes.

The latest batch reconciles Orphix Venom’s three distinct published distributions, eight Endo outcomes and 28 superseded projections. The original heading omits difficulty labels; two distributions retain that uncertainty. Ended Galleon and Orphix routes are explicitly unavailable. The preceding batch separates Galleon of Ghouls weekly repeat tables and inbox grants, and verifies 14 Ghoul drops with their 5% outer roll and Olympus access. The preceding batch combines six Hallowed Flame Kuva slot pairs and records historical event access for all its item and currency routes. The preceding batch corrects Cannon Battery resource rolls and archives three misattributed projections. The preceding batch removes the misnamed Mutalist Cannon Battery duplicate table and three corresponding item projections, with evidence crosswalks. It also combines repeated Hallowed Flame currency slots within complete rotations. The preceding batch reconciles Phases 1, 2 and 4, including direct radiant rewards and 52 superseded projections. The preceding batch reconciles the Phase 3 first and repeat rewards and the separate Archgun Deployer inbox grant. It removes nine superseded projections with a provenance crosswalk. The preceding batch corrects Void Surplus vendor rewards, the paid Endo payout, and the independent escalating Signa roll. Six Orokin blueprint StoreItems projections were consolidated with an evidence crosswalk. Five timed booster identities remain blocked because the pinned catalog does not identify the 24-hour variants. Their published table facts are visible in the source details. Six individual Syndicate Relic Pack pools remain blocked. Grandmother decoration prices and the disputed Vapor Specter rank remain partially documented.

Regenerate with `npx tsx scripts/generate/generateNormalizedAcquisitionRoutes.ts`. Run `npx tsx scripts/auditAcquisitionOverhaul.ts --candidate`, the historical baseline audit and `--current-main` comparison. See validation and history for results. Preserve evidence and fingerprints. Do not certify an item until its alternative methods have been checked.

## Open gates

The zero-unknown and full-corpus gates remain open. The optimizer comparison is inconclusive. Independent source review, final browser and performance comparisons, and PR delivery remain open. No PR has been opened. No merge or deployment is authorized.
