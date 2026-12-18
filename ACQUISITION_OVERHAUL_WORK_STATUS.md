# Acquisition overhaul work status

## Active acquisition checkpoint

The generated ledger contains 24,555 identities. 949 are fully verified, including 30 acquisition dispositions and 919 non-item dispositions. 23,606 remain unverified, including those with known but incompletely reviewed methods. The item ledger is 3.865% complete and the source queue is 14 of 840 verified (1.667%). 13,175 identities have no recorded direct route or recipe after excluding verified non-items. These signals do not establish unobtainability.

The normalized semantic key finds 0 duplicate groups. Cross-source equivalence remains open. The Perita and Jade batches removed 40 and 3 superseded projections respectively. Jade component projections were associated with crafted components instead of blueprints. The corrected mapping retains original evidence and uses the published Ascension reward slots. Seven Ordis exchanges now record Vestigial Motes costs and the Jade Shadows prerequisite. Harmony, Cantare and Evensong blueprints also have verified Ascension slots. The candidate has 3,720 unknown-chance routes, including 15 explicitly unpublished chances. The 263 remaining published-chance leads all have conflicting rolls and require table-identity review. The Steel Path Vainthorn quantities have no published relative probabilities and are excluded from that lead count.

Reproduce with `npx tsx scripts/reportAcquisitionProgress.ts --check`. The generated metrics and probability leads are in `scripts/data/acquisition-overhaul/progress-metrics.v1.json` and `missing-probability-leads.v1.json.gz`. Route ID deltas against the pinned base include enrichment and migrations. The crosswalks separately count superseded projections.

The Vay Hek batch corrected Cryo Rounds and Molten Impact to 4.42% per kill with a guaranteed source roll and Mastery Rank 5 access. Both published tables agree on these slots. Flow from Bailiff now records its 1.01% slot and 3% source roll. Arcane Fury has separate Hydrolyst kill and capture outcomes, and its superseded local projection was removed with a fingerprinted crosswalk. The Syzygy Sniper Ranger batch linked both complete published tables to their exact WFCD IDs, preserved the 5% and 20% source rolls, and removed eleven redundant item projections. The enemy variant behind each table remains unconfirmed, so the routes stay unavailable for recommendations. Terra Trencher, Scrofa Shield Osprey, Terra Oxium Osprey, Terra Shield Osprey and Terra Attack Drone now retain both linked distributions. Fifty-nine redundant projections were archived and 118 source-specific slots were preserved. The source variants remain unconfirmed. Next task is the remaining linked enemy tables, starting with Terra Manker. Continue the remaining exact-ID and source queues afterward. The optimizer queue remains in `optimizer-work-queue.v1.json` and is independent of this work.

## Earlier checkpoint

The overhaul remains in progress on `codex/acquisition-data-overhaul-current-main`, based on `c76cedf4dfbcbff49242c74205b7eb015e7dcf62`. The isolated worktree is `C:/Users/forrest/.codex/worktrees/acquisition-data-overhaul/Tenno-Hub`. The original checkout contains unrelated changes and remains untouched.

The candidate contains 24,555 identities, 51,987 routes and 1,890 recipes. There are 10,851 scoped field reviews covering 13,718 routes. Thirty acquisition items are certified and 919 non-item entities have verified dispositions. Another 4,545 identities are in progress, 19,058 pending and three blocked. Scoped reviews do not certify items. Structural paths are 1,918 permanent, 495 conditional and 22,142 unproven. The uncompressed route snapshot SHA256 is e84301a3c0957562581852dc2cb24b1494c2cc3a0e2dea6c38b2da8428fb41a2 and the compressed SHA256 is 873be258c4548c42e21376f4aad0f09a10f04631c70b732505da412945f44fa6.

| Milestone | State |
| --- | --- |
| M0 | In progress. Census and dependency closure exist. Controlled performance and full journey comparison remain open. |
| M1 | In progress. The source queue has 840 records, including 553 pending, 257 in progress, 16 blocked and 14 verified. |
| M2 | Open. Most item completeness reviews and field verification remain outstanding. |
| M3 | In progress. Shared availability and relic gates exist. Full consumer verification remains open. |
| M4 | In progress. Shared presentation and source details exist. Broader journey coverage remains open. |
| M5 | Open. Optimizer regression, independent source review, browser performance comparison and review-ready PR remain outstanding. |

## Validation checkpoint

The non-optimizer suite passed 1,709 tests across 237 files. The search performance checkpoint is committed as 886c9911. Individual optimizer comparisons for timed-out shards 41 and 51 are running with a 480-second test timeout. The persisted partial comparison contains 3 completed cases. Check for an existing comparison process before resuming. Its live report is in the system temporary directory as tenno-acquisition-optimizer-timedout-comparison.json. Continue with the original `--retry-report` and `--compare-workdir` command recorded in the validation notes, using this partial report with `--resume-report`. Complete all remaining optimizer shards and compare failures. The goal remains open with no pull request, merge or deployment.

## Resume

Continue the source queue in `scripts/data/acquisition-overhaul/candidate-source-gaps.v1.jsonl.gz` and its review ledger, then exact-ID item completeness reviews in transitive-impact order. Preserve field evidence and fingerprints. Do not certify an item until alternative methods have been checked. The three blocked identities are ControlModuleResourceBlueprint, GalliumResourceBlueprint and MorphicsResourceBlueprint. Their exported recipes exist, but current player acquisition remains unverified.

The preceding batch removes 118 Isolation Vault category summaries covered by published final-stage routes. It also archives 60 relic-location projections, including 24 covered by published stages and 36 absent from the complete published source tables. The crosswalk retains the original evidence and fingerprints. These dispositions describe the source projections and make no claim that the relics are globally unobtainable. The pinned and current official snapshots agree on all 501 Isolation and Arcana Vault rows.

The latest batch adds 17 scoped regional resource routes for deployed Ambulas, Councilor Vay Hek, Jordas Golem and Mutalist Alad V. Five source rows are in progress, with 17 field reviews and three item coverage migrations. The Mutalist entry retains an unverified key cost.

The latest batch documents 12 regional routes and three direct Neural Sensor drops for the named Raptor variants on Naamah. The generic Raptor table has a different trigger and no independently documented spawn, so it remains blocked for source reconciliation. Fifteen scoped reviews and four source dispositions retain the evidence. Focused tests, production build and prerequisite, availability and obtainability audits pass.

Browser checks covered search, source details and a populated planner at phone, tablet and desktop widths. The non-optimizer regression passed 1,694 tests across 231 files in 20 shards before the latest focused changes. The six focused bounty and relic tests pass. Source, snapshot, prerequisite, availability, obtainability, production, recommendation, build and scoped lint checks pass. The final non-optimizer regression passed 1,709 tests across 237 files in 20 shards after the search changes. The optimizer regression was stopped after 44 of 90 shards for isolated browser testing. Forty passed, two failed and two timed out. Shards 34 and 40 reproduced their individual timeout and assertion on the clean baseline. Individual baseline comparisons for shards 41 and 51 have been started with a larger bounded timeout. Resume the saved report and investigate all failures before closing this gate. Additional shard timeouts require comparison. Controlled browser performance comparison remains open. No PR has been opened, merged or deployed. Do not mark the goal complete until all acceptance gates pass.

## Earlier checkpoints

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

## Search performance checkpoint

A deterministic compressed search index and a lightweight worker replace the large first-search worker bundle. The index has 22,036 entries and is checked by the new CI audit. The local paired preview measured first search at 729.5 ms on the baseline and 186.9 ms on the candidate before the debounce was reduced. Warm and populated planner samples, limitations and reproduction are recorded in `scripts/data/acquisition-overhaul/browser-performance.v1.json` and `scripts/benchmarkAcquisitionBrowser.mjs`. Browser performance acceptance remains open because cache state varied and the planner samples include mounting.

## Open gates

The zero-unknown and full-corpus gates remain open. The optimizer comparison is inconclusive. Independent source review, final browser and performance comparisons, and PR delivery remain open. No PR has been opened. No merge or deployment is authorized.

## Current Cipher follow-up

The 100x Cipher Blueprint has a distinct Tenno Lab route and a documented 15,000-Credit replication cost. The 12 medium and large Clan restore blueprints have separate research routes and reusable Foundry recipes. Individual clan research prerequisites remain partially known. Nine weekly Steel Path Circuit and Descendia booster slots are reconciled, as are three Conclave diagnostic rows. Six Void Storm bundle compositions remain blocked. Continue the regional resource source queue.

## Planner progression checkpoint

A local production preview showed that Seriglass Shard was labeled unknown despite its documented Grandmother exchange. The planner now distinguishes unrecorded progression from unknown acquisition evidence, and shows the relevant gates without recommending the route. Desktop browser verification and focused tests passed. Continue the regional source queue, then the exact-ID item queue. Full acceptance and PR delivery remain open.

## Deimos surface checkpoint

Added separate Haptic Frond, Vitrific Outcrop and Gravid Blastema routes for Ganglion, Lucent Teroglobe and Pustulite, plus their resource-container alternatives. The official Update 29 notes support the access gate and Ganglion source. Orokin Archives documents the three breakables and containers. Yield and selection rates remain unverified. These six scoped reviews do not certify the three items. Continue their bounty and alternative-method reviews, then the remaining exact-ID queue.

## Fortuna gathering checkpoint

Seven exact Orb Vallis resource identities now have separate actionable mining and container routes after Fortuna access. WFCD descriptions identify the vein colors and containers, and the official Fortuna notes list the mining resources. Fourteen scoped reviews preserve unknown yields and selection rates. Full item certification remains open. Continue the next highest-impact pending identity, Pyrol, including its Thumper alternatives.

## Thumper resource tables

The latest candidate has 52,136 routes and 1,890 recipes. Its 152 Thumper resource routes retain unresolved per-defeat probabilities. The source's 144 apparent independent rolls were corrected and eight already-unknown rows retain uncertainty. The queue contains 19,059 pending, 4,544 in progress, 949 verified and three blocked identities. Continue the exact-ID queue and verify Thumper resource membership and yields.

## Plains mining checkpoint

Ten exact Plains mining routes now identify red or blue veins and use the Cetus progression gate. Sentirum and Nyth retain the documented advanced-tool requirement as partially known access. The current candidate contains 52,136 routes, 1,890 recipes, 1,906 permanent, 497 conditional and 22,152 unproven structural paths. The queue contains 19,058 pending, 4,545 in progress, 949 verified and three blocked identities. Full item certification remains open.

## Thumper access checkpoint

The announced tiers and current feed agree for 114 of 152 Thumper resource routes. Those routes now carry source access evidence, with Cetus and New War progression gates for Narmer variants. Thirty-eight routes retain unknown access. Eighty-eight supported routes retain partially known variant access. The structural census is 1,918 permanent, 495 conditional and 22,142 unproven paths. The item queue remains 19,058 pending, 4,545 in progress, 949 verified and three blocked.
