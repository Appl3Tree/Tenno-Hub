# Acquisition overhaul work status

## Current checkpoint

The overhaul remains in progress on `codex/acquisition-data-overhaul-current-main`, based on `c76cedf4dfbcbff49242c74205b7eb015e7dcf62`. Work is isolated from the original checkout. The preceding validated presentation commit is `8068e27f`.

The candidate contains 24,550 identities, 52,091 routes and 1,876 recipes. There are 10,542 scoped field reviews covering 13,422 routes. Four acquisition items are certified and 919 non-item entities have verified dispositions. Another 4,481 identities are in progress, 19,143 pending and three blocked. Scoped reviews do not certify items. The compressed route snapshot SHA256 is 8853268c84e0851284b4410825ce5b21f5b1b8b188ef189f28500ba2f5b76314; the uncompressed audit SHA256 is 8853268c84e0851284b4410825ce5b21f5b1b8b188ef189f28500ba2f5b76314.

| Milestone | State |
| --- | --- |
| M0 | In progress. Census and dependency closure exist. Browser performance comparison remains open. |
| M1 | In progress. The source queue has 889 records, including 594 pending, 237 in progress, 22 blocked and 14 verified. |
| M2 | Open. Most item completeness reviews and field verification remain outstanding. |
| M3 | In progress. Shared availability and relic gates exist. Full consumer verification remains open. |
| M4 | In progress. Shared details, grouped regional methods and quantity tables, filters, sorting and the Void Surplus reward table exist. Broader journeys remain open. |
| M5 | Open. Full regression, independent review, browser comparison and review-ready PR remain outstanding. |

## Resume

The latest batch separates Isleweaver chest rewards from guaranteed Scuttler Husks and records The Hex and Steel Path access. Continue the remaining official-source and exact-ID item queues.

The latest batch separates 30 Fergolyte quantity slots across six Nokko bounty tables. Continue the Duviri Murmur Invasion Scuttler Husk quantity conflicts.

The latest batch reconciles Requiem Eterna as eight unrefinable 12.5% rewards under Update 42. The published 9.5% rows are retained as conflicting evidence. Continue with the dynamic reward-table conflicts for Nokko and Duviri Murmur Invasion.

The latest batch resolves Scorch, Seeker, Retribution and Arcane Steadfast reward identities, the Otak exchange, and Belric and Rania fragment routes. Scorch event access remains unverified. Continue the source and exact-ID item queues.

Inspect git status and read the goal. Continue the pending source queue, then the exact-ID item queue. The Icebind chest and completion rewards are reconciled. The Galleon of Ghouls historical alerts and current Ghoul drops are reconciled. Review remaining conflicting or incomplete source tables against their authoritative context before assigning routes.

The latest batch reconciles 12 Sortie item rewards and the separate Endo payout. Four unmapped published rewards remain blocked. Official Update 35 confirms The War Within and Mastery Rank 5 access. The unsupported Oro node gate was removed.

The preceding batch recognizes the eight reconciled Meso D1 Forma Blueprint slots and removes four conflicting-row diagnostics. Update 36.1 confirms the uncommon reward quantity.

The preceding batch separates the Kullervo's Hold Normal and Steel Path reward distributions and records the Kullervo and Orowyrm completion condition.

The preceding batch separates the Icebind chest Kuva and additional reward rolls, records the completion and first-completion grants, and migrates ten prior scoped reviews. Four timed boosters and the Forma Bundle remain blocked pending exact catalog evidence.

The preceding batch reconciles Orphix Venom’s three distinct published distributions, eight Endo outcomes and 28 superseded projections. The original heading omits difficulty labels; two distributions retain that uncertainty. Ended Galleon and Orphix routes are explicitly unavailable. The preceding batch separates Galleon of Ghouls weekly repeat tables and inbox grants, and verifies 14 Ghoul drops with their 5% outer roll and Olympus access. The preceding batch combines six Hallowed Flame Kuva slot pairs and records historical event access for all its item and currency routes. The preceding batch corrects Cannon Battery resource rolls and archives three misattributed projections. The preceding batch removes the misnamed Mutalist Cannon Battery duplicate table and three corresponding item projections, with evidence crosswalks. It also combines repeated Hallowed Flame currency slots within complete rotations. The preceding batch reconciles Phases 1, 2 and 4, including direct radiant rewards and 52 superseded projections. The preceding batch reconciles the Phase 3 first and repeat rewards and the separate Archgun Deployer inbox grant. It removes nine superseded projections with a provenance crosswalk. The preceding batch corrects Void Surplus vendor rewards, the paid Endo payout, and the independent escalating Signa roll. Six Orokin blueprint StoreItems projections were consolidated with an evidence crosswalk. Five timed booster identities remain blocked because the pinned catalog does not identify the 24-hour variants. Their published table facts are visible in the source details. Six individual Syndicate Relic Pack pools remain blocked. Grandmother decoration prices and the disputed Vapor Specter rank remain partially documented.

Regenerate with `npx tsx scripts/generate/generateNormalizedAcquisitionRoutes.ts`. Run `npx tsx scripts/auditAcquisitionOverhaul.ts --candidate`, the historical baseline audit and `--current-main` comparison. See validation and history for results. Preserve evidence and fingerprints. Do not certify an item until its alternative methods have been checked.

## Open gates

The zero-unknown and full-corpus gates remain open. The optimizer comparison is inconclusive. Independent source review, final browser and performance comparisons, and PR delivery remain open. No PR has been opened. No merge or deployment is authorized.
