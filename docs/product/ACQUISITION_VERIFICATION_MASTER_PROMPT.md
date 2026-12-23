# Tenno-Hub | Verify every acquisition path for every catalog entry

Implement this assignment in [Appl3Tree/Tenno-Hub](https://github.com/Appl3Tree/Tenno-Hub). Treat the unified Codex, artwork, previous acquisition work and other released features as the starting point. Preserve their working behavior. This assignment supersedes any earlier definition of acquisition completeness that accepts a guessed method, a review label or one known source.

## 1. The standard I expect

**Research every single catalog entry online. Discover every distinct way to obtain it. Verify every route and every material claim about that route. Make all of them accessible in the app.**

I should be able to choose any entry and answer these questions without leaving Tenno-Hub.

- What exactly do I receive here? Is it the finished item, a blueprint, a component, a currency, an unlock, a random roll or a bundle?
- What are **all** the ways I can obtain it? Which are available now, which require something from me and which were only available in the past?
- Where do I go, what do I do, what do I need, what will I spend, how much will I receive, how often can I try and what are the odds on each eligible attempt?
- If I cannot use one method, what are my alternatives? If I have to craft it, where can I obtain the blueprint and every ingredient, including their alternatives?
- What specific online evidence supports each answer, when was it checked, and how did you resolve disagreements?

**One confirmed source establishes that a route exists. It says nothing about whether the list is complete.** An entry with ten correct routes and an omitted eleventh route fails this assignment. An entry with every route listed and one invented cost also fails. The target is zero unknown acquisition mechanisms, zero assumed routes, zero unexplained omissions and zero false claims of verification.

Act as a senior engineer, professional Warframe veteran, researcher, UX designer and QA lead. Begin with a short written plan and proceed through research, implementation, integration, testing and release under the existing authorization. Use available agents for parallel research, engineering and independent review. Assign nonoverlapping work, keep source discovery independent of the production generator and appoint one integrator. Personally reconcile disagreements. Do not stop after a sample, a prototype, an audit or a high percentage. Time, token budgets and the number of records determine how to checkpoint and divide work. They cannot justify shrinking the assignment.

Use `/skill:grill-me` for decisions that genuinely require me. Ask directly if it is unavailable. Ask before removing a capability or changing hosting, cost or privacy. Resolve ordinary engineering choices independently. Keep any unrelated work intact. No filler comments, task diaries in code, production placeholders, fabricated values or weakened tests.

## 2. Reproduce these findings and close the gaps in the current checks

Inspect the actual checkout, remote main, pending work, applicable project guidance, data workflow, automation and deployed version. Start an isolated branch from current main. Keep existing user saves, cloud data and other worktrees safe. Pin the code revision, data manifests and current game update for the baseline. Record any difference between the review snapshot, production and the new working branch.

The planning review used [commit 5d501c36b8](https://github.com/Appl3Tree/Tenno-Hub/tree/5d501c36b819a0ba9426bc15efc4e3cbe83c2cce). Recompute the following before making changes. These are starting observations with different denominators.

| Evidence at that revision | What to investigate and correct |
|---|---|
| The [obtainability audit](https://github.com/Appl3Tree/Tenno-Hub/blob/5d501c36b819a0ba9426bc15efc4e3cbe83c2cce/src/data/_generated/farming-obtainability-audit.v1.auto.json) had 6,866 rows, including 338 distinct IDs marked `unknown`. All 338 matched the [remaining dispositions](https://github.com/Appl3Tree/Tenno-Hub/blob/5d501c36b819a0ba9426bc15efc4e3cbe83c2cce/scripts/data/acquisition-overhaul/remaining-item-dispositions.v1.json). | Reopen all 160 recent-update, 103 cosmetic, 43 gameplay and 32 event or promotional cases. Prove each identity and the actual mechanism or justified status. Some may be wrappers or aliases. Continue through every record outside this queue. |
| The [validator](https://github.com/Appl3Tree/Tenno-Hub/blob/5d501c36b819a0ba9426bc15efc4e3cbe83c2cce/scripts/auditFullAcquisitionValidation.ts) accepts a matching `verified-unproven-*` entry for its reviewed-unknown check. Its searchable-entry guard accepts a route or source, a recipe, or a runtime disposition. A separate core access check allows an unknown rate below 2%. | Preserve useful structural checks. Add strict item, source, route, field and UI checks. Keep account-dependent access separate. The presence of a disposition, recipe, URL, recognized provider or source ID cannot certify complete acquisition research. |
| The [route audit](https://github.com/Appl3Tree/Tenno-Hub/blob/5d501c36b819a0ba9426bc15efc4e3cbe83c2cce/src/data/_generated/acquisition-route-audit.v2.auto.json) reported 52,900 routes and 55,846 input rows, with 4,808 unmatched and 2,768 ambiguous labels. The [candidate summary](https://github.com/Appl3Tree/Tenno-Hub/blob/5d501c36b819a0ba9426bc15efc4e3cbe83c2cce/scripts/data/acquisition-overhaul/candidate-summary.v1.json) reported 52,777 routes. | Reconcile revision, scope, generation order, duplicate handling, aliases and final shipped IDs. Determine which labels received a later correction. A difference in counts alone cannot establish missing routes. Generate all acceptance figures from the same tested candidate. |
| The quarantine ledger held 532 rows. The reviewed `item-certifications.v1.json` contained 2,430 distinct item IDs. None of those certification objects included the literal domain `warframe.fandom.com`. | Reassess rejected routes and the full evidence chain. This inspects one file and cannot establish what other reviews were performed. Require traceable online checks of the three named sources for every entry and route, including previously certified ones. |

Inspect `scripts/lib/reconcileCatalogAcquisitionCoverage.ts` and the runtime disposition generator. Identify cases where name patterns, category defaults, a guessed wiki URL or a generic explanation are presented to the player as an acquisition method. Keep useful identity hints for discovery. Require a separate proof step before promotion to a verified route, unavailable classification or planner recommendation.

## 3. Make these live examples permanent regression tests

These observations came from the desktop app displaying version `5d501c3` and from the online references below. Reopen the sources. Pin precise versions for deterministic tests. Check the current game state separately so these examples never become permanent hard-coded facts.

### A. Judgement Points requires three actionable arena routes

Search for [Judgement Points](https://appl3tree.github.io/Tenno-Hub/#search-detail?kind=item&id=%2FLotus%2FTypes%2FItems%2FMiscItems%2FKelaArenaToken). The description named Nakki, Yam and Vodyanoi. The How to Get tab showed “Special Gameplay”, a general sentence about Rathuum on Sedna and a wiki link. It gave no per-arena breakdown.

The [Warframe Wiki Rathuum table](https://wiki.warframe.com/w/Rathuum?oldid=2697818) and [Fandom Rathuum table](https://warframe.fandom.com/wiki/Rathuum) both showed these values. [Digital Extremes Update 20](https://www.warframe.com/en/patch-notes/pc/20-0-0) also documents the reduced Yam and Vodyanoi entry requirements. A text search of the reviewed official PC drop table found the nodes but no exact “Judgement Points” reward label. Investigate aliases and reward mechanics before concluding what the table covers.

| Arena on Sedna | Minimum points held to enter | Points earned on a win |
|---|---:|---:|
| Nakki | 0 | 10 |
| Yam | 10 | 15 |
| Vodyanoi | 15 | 25 |

Represent each arena separately. The points required to enter these arenas remain in the player's balance. Separate the Merrow requirement and consumption rules from earning points. Test starting balances of 0, 9, 10, 14, 15, 24 and 25 with other gates satisfied, plus a profile whose balance is unavailable. Verify that the route list, prerequisite explanation and planner agree. A new player must be able to see how to start from zero without a circular dependency.

### B. Citrine shows why two matching wikis can still disagree with the official source

Inspect [Citrine Blueprint](https://appl3tree.github.io/Tenno-Hub/#search-detail?kind=item&id=%2FLotus%2FTypes%2FRecipes%2FWarframeRecipes%2FGeodeBlueprint), all three component blueprints, their crafted components and [the finished Warframe](https://appl3tree.github.io/Tenno-Hub/#search-detail?kind=item&id=%2FLotus%2FPowersuits%2FGeode%2FGeode) as separate records.

- The [official PC drop table](https://www.warframe.com/droptables) dated December 16, 2026 showed 8.62% for the main blueprint and 5.65% for each component blueprint in Mars, Tyana Pass, Rotation C. The [Warframe Wiki Citrine article](https://wiki.warframe.com/w/Citrine?oldid=2814551), its [Mirror Defense table](https://wiki.warframe.com/w/Mirror_Defense) and [Fandom Citrine article](https://warframe.fandom.com/wiki/Citrine) displayed 9.30% and 6.10% respectively. Investigate scope, table changes and later hotfixes. Prefer the matching current DE row for the published PC odds unless stronger, newer evidence supersedes it. Preserve the disagreement and rationale.
- [Update 32.3](https://www.warframe.com/en/patch-notes/pc/32-3-0) documents the mission route, the Otak exchange and the Market option for the finished Warframe. Verify which product each provides. Check every blueprint's exact costs in both fragment types. Both wiki articles listed 500 of each fragment for the main blueprint, 350 of each for Chassis and Neuroptics apiece, and 300 Belric plus 350 Rania for Systems. Verify the 1,500 Belric and 1,550 Rania total for all four, then prove that already-owned blueprints reduce it correctly. Verify each currency's own earning methods and normal versus Steel Path quantities.
- The live main blueprint showed both Otak and Tyana Pass. Its visible “Wiki” links led to DE patch notes and the Tenno-Hub repository root respectively. Open the links and confirm that the destination actually substantiates each displayed fact. Label each authority correctly and lead players directly to the evidence for the specific claim.
- Exercise an all-drop path, a full exchange, mixed purchases after partial drops, owned ingredients, the Foundry recipe, direct purchase and any verified bundles. Keep blueprint alternatives separate from finished-item methods. Search for other methods even after this list passes. Removing Otak while leaving a perfectly valid Rotation C drop must fail the completeness test.

These two examples are starting tests. Solve the general problem across the entire catalog.

## 4. Establish the complete research scope independently

Build a canonical inventory from the union of all relevant datasets and actual player-facing views. Do this before using the existing acquisition index as a comparison. An ID absent from that index may be the most important case to find.

Include Codex results with or without verified release dates, Inventory, Search, Mods, Arcanes, Relics, recipes, nested ingredients, equipment, progression, goals, vendors, account references, live rewards, every planner and entries that appear only through linked details. Cross-check external game data and online reward lists for missing legitimate items. Add missing entries that belong in Tenno-Hub with the same research and integration. Preserve the identity of retired items a returning player may still own.

Include every Warframe and variant, weapon and modular part, companion and equipment item, vehicle, Archwing, Railjack and Necramech item, Mod, Arcane, augment, Riven family, adapter, Incarnon, upgrade, blueprint, relic and refinement, resource, currency, token, fish, mineral, key, gear, pack, consumable, cosmetic, decoration, event item and miscellaneous collectible. Include abilities, quest and account unlocks, scans, titles and other tracked objectives where the player earns or unlocks something. Discover additional types from the data.

1. Assign exact canonical IDs, game paths, source-specific IDs and reverse aliases. Preserve separate identities for the main reward, store listing, bundle and its contents, recipe, finished output, ingredients, base item, variant, quantities, ranks and platform-specific products where they have different acquisition semantics.
2. Prove mappings for prefixes, alternative spellings, localized labels, renamed items, old names and redirects. Treat text matches and parent links as candidates. Validate ambiguous cases online. Resolve same-name items individually. Check whether apparently repeated quantities are separate payout slots or different products.
3. Separate legitimate items from noncollectible metadata, aliases, internal delivery wrappers, mission descriptors and erroneous third-party records. Retain a complete crosswalk and record positive evidence for each exclusion or redirect. Redirect a player-visible wrapper to its real acquisition with a plain-language explanation. A site having no page for something cannot prove it is invalid.
4. Maintain distinct counts for raw rows, canonical entries, aliases, exclusions, acquisition-bearing entries, methods, contexts, reward slots, prerequisite edges and UI placements. Account for all IDs exactly once within each stated denominator. Report scope changes explicitly. Never reduce the denominator to the Inventory subset, one snapshot, searchable entries, popular items, currently available items, records already matched or planner-compatible methods.

## 5. Mandatory online verification protocol

**For every canonical entry and every candidate acquisition, check all three source families below online during this assignment.** Include items with zero, one and many existing methods. Recheck even routes labeled official, verified or complete. Record the result of each comparison. A local data refresh, a repository link, prior certification, plausible game knowledge, a URL constructed from a name or a search-engine snippet cannot fulfill this obligation.

| Required source | Work required for each identity and route |
|---|---|
| [Digital Extremes drop tables](https://www.warframe.com/droptables) | Retrieve the current publication, record final URL, publication date, platform and content fingerprint. Inspect every applicable section, table, pool, slot, alias and reward form. Verify identity, chance, quantity, roll conditions and all occurrences. Check each relevant node, stage, difficulty and rotation, including similarly named entries. Record the actual scope searched when a method is absent or outside the publication. |
| [Warframe Wiki](https://wiki.warframe.com/) | Read the item or the precise parent/list entry, acquisition prose, tables, footnotes, notes, patch history and relevant linked sources. Follow each applicable mission, vendor, shop, event, enemy, container, relic, bundle, crafting or other mechanic page. Inspect rendered tables, templates and data modules where supported. Verify what the player must actually do. |
| [Warframe Fandom Wiki](https://warframe.fandom.com/wiki/WARFRAME_Wiki) | Independently inspect the legacy article, aliases, lists, acquisition tables, notes and linked source pages at `warframe.fandom.com`. Look for older acquisition methods, changes, removals and alternatives. Log the exact historical context and verify continued availability separately. A redirect to another wiki is a redirect, never a second independent confirmation. |

**Additional research is mandatory whenever needed to establish completeness.** Search official [patch notes and hotfixes](https://www.warframe.com/patch-notes), [Warframe news](https://www.warframe.com/news), event notices, official guides, DE staff posts, current World State data, precise Public Export records, vendor inventories, reward pools, platform notices and other reliable specialist references. Search the item together with its source, old names, alternate methods, price changes, removals and subsequent returns. Follow original citations behind guides. Treat player posts, videos and community reports as leads requiring appropriate corroboration. Consult sources that can actually substantiate the claim. A reward table usually cannot establish a purchase price.

### What counts as checking a source

- Retrieve and inspect the relevant content. Save the actual URL, revision or publication, retrieval time in UTC, source fingerprint and precise locator. A locator can be an article heading plus row key, game-data path and field, or a drop-table section, node, pool, rotation and slot. Record the fact supported in your own words and retain the minimum permitted evidence needed to reproduce it.
- Fetch a full online table once per revision and reuse it across records when appropriate. Each item and method still needs an explicit, testable match to the applicable rows or evidence of the exact search performed. Shared pages may support many items only when each identity and its context are demonstrably covered. Read the acquisition prose and linked tables that contain information absent from structured data. No blanket category certification.
- Distinguish **supports**, **contradicts**, **historical only**, **searched with no matching claim**, **outside the source's scope**, **missing article after alias and related-page checks**, and **access or parsing failed**. Record the search terms, resolved redirects, pages and sections checked, version and reason. If an article is missing, search parent pages, tables, redirects, former names and source pages. A failed request, empty shell, challenge page, partial scrape, truncated table or unreadable template cannot count as a negative result.
- Respect access rules, rate limits, attribution and redistribution requirements. Use supported APIs, permitted bulk exports, normal browsing and revisioned snapshots retrieved or revalidated online. Retry transient failures responsibly. Use another permitted interface for the same source when possible. Keep blocked checks open, pursue independent research and continue unaffected work. Never fabricate a visit, replace a mandatory source check with a different domain or ask the player to supply research the agent can obtain.
- Each verified route needs positive, specific evidence for its exact reward and method, plus evidence for every material fact. Seek independent corroboration where available. The three checks need not yield identical positive results. The official table itself warns of coverage and update limits. Check its published platform before extending any result across platforms. A verified vendor, quest or milestone reward can be absent from it. A documented no-match describes that source's coverage only.
- Track source lineage. Both wikis may share copied text or tables. WFCD can reproduce DE data. A wiki module and a page rendering that module may be the same evidence. Avoid counting repeated publications as independent votes. [DE's wiki announcement](https://forums.warframe.com/topic/1439599-wiki-updates-bug-reporting-discord/) provides context for the migration.
- Resolve disagreements at the level of individual facts. Compare exact identity, reward form, platform, mode, stage, date, update and denominator. For published odds, prefer the most current applicable DE evidence. For a price, eligibility rule or reset use evidence explicitly documenting that field. Check for newer official corrections and differences between historical and current mechanics. Record competing values, decision, authority, reason and review date. Never average rates, choose the most convenient number or select the majority automatically. A material unresolved conflict blocks completion.

### Evidence that can be audited

Extend the existing ledgers and schema. Keep source observations, facts, review decisions and runtime outputs distinguishable. At minimum, persist the following logical records, using existing conventions where possible.

| Record | Required contents |
|---|---|
| Entry | Canonical ID, aliases and variants, type, scope decision, all candidate route IDs, verified current and past methods, applicable source families, reviewer, review revision, unresolved work |
| Source check | Entry ID, candidate or route, named provider, URL and final destination, source revision, retrieval timestamp, locator or negative-search scope, status, extracted facts, related checks and lineage |
| Opportunity | Stable route ID, exact output, source and context, prerequisites, costs and inputs, reward rules, time and platform limits, availability history, dependencies, evidence references by field |
| Decision | Candidate claim, accepted or rejected value, competing sources, exact justification, effective period, reviewer, fingerprint of dependencies and conditions that reopen it |
| Verification | Expected methods independently found, implemented methods, rendered methods, recommendation eligibility, missing or extra IDs, tests, evidence links, last validated code and data revisions |

Every route must link to the evidence for its individual claims. Every source observation must link back to its disposition. Prevent circular evidence chains where the generator writes its own proof and a test merely rereads it. Keep raw research material and diagnostics out of the initial client payload. Supply usable source links within the app.

## 6. Find missing alternatives in both directions

Build two independent inventories before reconciling them against the product. The purpose of the second pass is to catch a route nobody thought to search for on the item page.

1. **Item to sources.** For each entry, assemble its complete set of ways to earn, purchase, claim, receive, unlock, convert, craft or reacquire it. Inspect every method mentioned in the required sources, including footnotes and conditional alternatives. Follow related pages. Verify every existing production route again. Track coverage by applicable family even after finding a confirmed method.
2. **Sources to items.** Independently enumerate all published reward tables, vendor and rotating inventories, mission rewards, nodes, enemy pools, quests, events, market listings, packs, recipes and other source families. Start from external source inventories. Reconcile every applicable reward occurrence to its canonical target, including entries the current app fails to match. Check that conditional tables, nested pools and multiple quantities survive ingestion.
3. **Reconciliation.** Take the union of both discoveries, earlier production routes, explicit overrides, quarantined candidates and newly discovered online evidence. Investigate every difference. Record accepted current, conditional, historical, duplicate with a canonical target, rejected with proof, or unresolved. No silent discard of ambiguous names, unmatched slots, secondary evidence or rare methods.
4. **Independent review.** Have a separate reviewer or independent verification pass reconstruct the expected set without relying on production route lists. Challenge every one-source item, every exclusion, all unavailable and trade-only claims, all inherited assumptions and every conflict. Review the rest of the catalog too. Require exact per-ID equality of the verified set, shipped data and user-reachable detail view. Compare the identities, every material field and the number of times each reward slot occurs. Matching totals can hide a missing route and an extra duplicate.

Use a source-family checklist per item, with defensible reasons for inapplicable families. Fully covered means all relevant sources were inspected, every candidate has a justified outcome, every required source check was completed, and no alternative remains unresolved. An empty list is never its own proof.

Build an executable completeness check. For each ID compare the independently researched opportunities with the opportunities present in the production data and with those reachable after expanding the default unfiltered UI. Output the exact missing, extra, duplicated and field-mismatched opportunities for both comparisons. Check historical opportunities separately. Also look for entry IDs absent from any stage, source occurrences lacking a final decision, and missing pairs of required provider and entry or route. Generate those expected pairs from the independent inventory so dropping an entry from the application cannot remove its test. Fail the check on any unexplained difference.

## 7. Model the actual ways Warframe awards things

Treat a method as a distinct player action or offer with its own conditions. A mission, a vendor exchange and a Foundry recipe are different methods. A mission can contain multiple locations, reward contexts, rotations and payout slots. Preserve all of them. Multiple sources that describe the same opportunity strengthen its evidence without creating extra chances.

Use stable identifiers for the reward, acquiring action, location or seller, offer or pool, mode, rotation, stage, slot, platform and effective period as applicable. Store changing values as versioned facts. A corrected probability for the same slot is a correction. Separate concurrent contexts with different terms must remain discoverable. Keep the source's original row identity and multiplicity through all grouping. A simple item-plus-source key can lose real alternatives.

### Required source families

| Family | Details to research and show where applicable |
|---|---|
| Star Chart, endless, special and weekly missions | Planet, node, mission, variant, difficulty, reward tier, round or objective earned, rotation sequence, branching conditions, cache counts, optional objectives, bonus rolls, weekly track, point threshold and reset. Explain how to reach the named rotation. |
| Bounties, open worlds and multi-stage activities | Hub or board, exact bounty, pool, active cycle, stage, bonus objective, additional reward, completion requirement, Steel Path differences and time windows. Distinguish a whole-bounty summary from individual stage rolls. |
| Enemies, bosses, containers and environmental resources | Enemy and variant, encounter location, spawn conditions, kill or capture, body or cache type, regional pool, trigger chance, conditional reward chance, quantity range, harvesting, scanning, fishing, mining, conservation, processing and extractor eligibility. Verify the actual locations where a player can act. |
| Relics and Prime equipment | Every relic containing a reward, all refinements and chances, all ways to acquire the relic, eligible fissures, vault status, held relics, packs, Resurgence rotations, Aya and Regal Aya where applicable. Distinguish obtaining a relic today from opening one already owned. |
| Shops, exchanges and syndicates | Exact NPC, hub, menu, offer, faction, rank, quest, standing, currencies, item payments, quantity, limits, restock, alternatives and simultaneous costs. Include rotating offerings, event shops, Baro, Varzia, Nightwave, Simaris and any new sources. Separate eligibility from today's stock. |
| Quests, progression and recurring choices | Step, prerequisite, original grant, choice pool, selection rules, repeatability, replay reward, replacements, lost-item recovery, rank-up gifts, login milestones, inbox and challenge rewards. Verify whether a replay awards another copy. |
| Crafting, research and conversions | Every recipe, acquisition of its blueprint, personal replication versus clan research, ingredient quantities and alternatives, reusable versus consumed blueprints, build time, output count, credit cost, reusable tools, conversion yields, dismantling, transmutation and fusion where actually applicable. |
| Specialist systems | Circuit and variant tracks, Duviri, adversaries, Railjack, Incarnons, Focus, companions, incubator genetics, modular equipment, random rolls, Conclave, events, bosses, milestone rewards and new update-specific systems. Follow the real choice, unlock, collection and delivery sequence. |
| Market, cosmetics, bundles and external offers | Finished item versus blueprint, Credits versus Platinum, purchase versus gifted receipt, bundle contents and exclusivity, entitlement, platform, regional differences, Prime offers, TennoGen, codes, Twitch Drops and time-limited promotions. Prove each product is genuinely offered and label paid or external methods explicitly. |

Extend this table whenever a source reveals another mechanism. Treat each verified alternate exchange or recipe as a separate option. Include every earning location and source-specific condition even when the UI groups them under a common heading.

### Probability, quantity and cost semantics

- Store the exact published value, unit, precision and denominator. Distinguish per enemy, per triggered table, per eligible roll, per reward slot, per successful rotation and per mission completion. Distinguish a guaranteed award from an eligible random roll and a deterministic exchange.
- Explain how a nested roll works. Multiply a trigger by a conditional chance only when the documented relationship supports it. If a published number already includes the trigger, do not apply it twice. Preserve separate rolls, guaranteed plus bonus rewards, exclusive slots, weighted choices, pity mechanics and caps. Avoid assuming independence.
- Keep duplicated-looking rows until their slot semantics are proven. A table can have multiple distinct payouts for the same quantity. Show a combined probability only when aggregation is mathematically justified and the underlying rows remain inspectable. Do not normalize rounded or incomplete tables. Validate percent versus fraction conversions, tiny probabilities and genuine zeroes.
- Preserve exact counts, guaranteed minimums, maximums, ranges, batch outputs, duration, reward choices, purchase limits and pack contents. Separate AND costs from OR alternatives. Distinguish a minimum balance, a nonconsumed tool, a one-time unlock and a spent resource. A missing price never implies a free offer.
- For estimated runs, time or resource efficiency, show the assumptions and units and label the result as an estimate. Never rank a per-enemy rate against a per-rotation rate as though they describe identical effort. A guaranteed vendor purchase still requires earning its currencies.

### Dependencies and player state

Build or extend a shared graph of acquisition actions and exact outputs. Model alternatives as OR branches and required inputs as AND branches. Follow **every** blueprint, component, intermediate, currency, key, material, quest and acquisition-enabling item to verified starting points. Show all meaningful branches with progressive disclosure. Factor shared subgraphs instead of expanding every possible permutation. Detect cycles, self-reward loops and repeated dependency expansion. A valid alternate entry into a cycle must remain usable. An item requiring itself with no proven starting route fails.

Test owned balances, multiple goals sharing ingredients, batch rounding, leftover yields, alternative recipes, partial inventory and already consumed quest rewards. Avoid double spending, double credit for the same reward and assuming an owned reusable blueprint is consumed. Model players combining different methods and switching plans after each drop.

Evaluate four independent questions for each method.

1. Is this a verified way to acquire this exact thing, and during which game versions?
2. Is the method permanent, rotating, event-bound, temporarily inactive, platform-restricted or retired?
3. Is the activity or offer active now, and how fresh is the observation?
4. Can this player use it given their progress, choices, inventory and limits?

A signed-out player or stale World State does not erase known methods. Show the prerequisite or schedule and the last reliable observation. Avoid pretending a player has zero points, completed a quest or qualifies for a route when their state is unavailable. A temporarily inactive source still belongs in the full listing with accurate timing. “Ignore progression” must never make a retired event, unavailable vendor or inaccessible platform actionable.

Preserve the project's player-trading rule. Check and record trade eligibility separately, including whether only a part or blueprint is tradable. Exclude player trading from normal farming paths and recommendations. Show a verified trade-only note when it is the only remaining means of obtaining that exact item. Do not add live trade listings or price optimization. Exchanging resources with an NPC is an in-game method and must be fully documented.

## 8. Zero unknown acquisitions without inventing facts

Every legitimate record must finish with a positive, evidence-backed explanation of how the player obtains it or why no current acquisition is possible. Identify recurring, currently inactive, previously issued, permanently retired, conditional on owned inventory, replacement-only, inherent and automatically granted cases accurately. Give the original route, what changed, when, any other ways still valid and the source. Check for reissues, alternative bundles, platform exceptions and reacquisition mechanisms before calling anything unavailable. Do not invent a return date.

`Special Gameplay`, `Special Acquisition`, `verified-unproven`, `assumed`, `possibly from events`, `no direct drop verified` and a generic wiki link are unresolved research when they substitute for an actual explanation. Relabeling a gap, adding a reason to an unknown row, hiding the How to Get tab, suppressing an error or removing the item fails this assignment.

Handle missing information precisely.

- **Unknown method, unverified claim, ambiguous identity or incomplete source search.** Keep open, investigate further, exclude unsupported recommendations and block sign-off.
- **Known method with no applicable numeric drop chance.** Explain the deterministic action or exchange. Mark the probability field inapplicable.
- **Known method with a genuinely unpublished detail.** Exhaust the named sources and additional research. Record the specific missing field, searches, evidence, why publication could not be established, consequences and next review trigger. Say exactly which value has no published figure if it matters to the player. Forbid using this status to waive an underlying method, a missing required step, a claim available online or unfinished research.
- **Uncertain personal state or expired live data.** Keep the verified game rule visible, expose the relevant state limitation and offer recovery. Do not inflate acquisition uncertainty or imply a current recommendation.

If an external limitation truly prevents verification, continue every independent task and report the exact remaining IDs, claims, attempted sources and blocker. The result remains incomplete. A zero on a dashboard must follow from resolved evidence.

## 9. Implement the corrections in the product

Follow the actual data flow from network retrieval to generated evidence, canonical routes, runtime indexes, rendered controls and planner decisions. Fix errors at their source. Reuse the existing structures when practical. Do not patch generated files by hand or maintain a separate list that only the audit can see.

### Engineering work to inspect on current main

- Review `scripts/refreshOfficialDropTables.ts`, the official parser and `scripts/generate/generateNormalizedAcquisitionRoutes.ts`. The reviewed generator reads approved and current snapshots. Prove which version supplies each shipped field. Diff every relevant section after a change. Detect stale pinned overrides, omitted headings, malformed tables, changed labels, duplicate slots, partial downloads and hard-coded observation dates. The previous snapshot can remain a recovery point.
- Inspect the existing research reviews, item certifications, source coverage, quarantine, identity crosswalks, `src/domain/items/normalizedFarmingData.ts`, availability classification and the full validation script. Make provider, exact context, verified status, evidence scope and freshness enforceable. Compare complete DE rows including section, item, pool, mode, rotation, stage, slot, quantity and rate where applicable. Matching only a source ID and label cannot validate those facts.
- Trace `src/catalog/items/itemAcquisition.ts` through the synchronous index, lazy route buckets, aliases, synthesized vendor offers, normalized dataset and production recipes. At review time a represented vendor source could suppress additional synthesized offers from that source. Test multiple offers from one vendor with distinct payment options before deciding whether any are lost.
- Trace `itemAcquisitionMethodsLoader.ts`, `ItemAcquisitionMethods.tsx`, `AcquisitionRouteList.tsx`, `groupAcquisitionRoutes.ts` and `SearchDetail.tsx`. Test partial blueprint-load failures, source-scoped lists, empty filters, deduplication, hidden groups, market panels, method counts, sorting, expansion limits and evidence selection. The reviewed loader skipped rejected blueprint fetches in one loop. Ensure a failed branch produces a visible retryable partial state and can never masquerade as a complete list.
- Verify that Inventory and Codex access indicators, vendor views, World State, search results, Goals, crafting trees, Star Chart drops, Requirements, Farming Planner, Relic Planner, Build Planner and all other consumers agree on the same facts. Preserve legacy deep links, release filters, artwork, item quantities, rank calculations, acquisition history, import and saved progress. Correct factual disagreements once in the shared layer.

### Player experience

Make **How to Get** the complete, fast, readable destination. Lead with a short actionable summary, show availability and alternatives immediately, and provide details without overwhelming the player.

- Group by meaningful actions such as earn in a mission, purchase from a vendor, craft, purchase directly, claim a reward or use an owned relic. Distinguish current, locked, rotating, unavailable and historical paths. Keep all routes discoverable from the default view. Give recommendations their own clearly explained role. They cannot replace or silently restrict the full list.
- State exactly what a count represents. For example, “2 methods across 8 locations” is useful only when those groups and locations reconcile. Show counts for hidden results and a clear reset. A source-specific view must offer a direct way to see every method. A user reaching the end of a large list must be able to inspect the last route and every grouped alternative.
- Show the exact reward, where to go, action, mode, rotation or vendor menu, eligibility, payout, costs, chance basis, limits and timing in the first useful detail. Link to the correct node, vendor, relic, prerequisite, currency, blueprint and ingredient. Preserve context, focus, search, patch and scroll position when returning. Respect spoiler controls.
- Provide correctly labeled links such as “DE drop table”, “Update notes”, “Warframe Wiki” and “Fandom archive”. Use stable deep links where possible. If a giant official table has no reliable anchor, display its precise section, node, rotation and reward beside the link. Give users a way to identify the exact row. Keep historical citations and superseded rates distinct from active values. Avoid dead links, repository homepages as proof and a catch-all “Wiki” label.
- Test polished layouts in both themes on desktop and touch mobile. Keep long vendor names, currencies, percentages, prerequisite explanations and comparison rows readable at narrow widths. Support keyboard use, screen readers, reduced motion, focus recovery, accessible expanders and WCAG 2.2 AA. Never rely on hover, color or horizontal overflow to reveal essential details.

### Refresh, privacy and performance

Do the research during controlled synchronization and review. Ship validated facts and compact per-entry evidence with the app. No personal archive, local import or live third-party lookup is required to see static acquisitions. Keep saved data, credentials and private account information out of source requests, review artifacts and public builds. Preserve the permitted scope of existing AlecaFrame data.

Use deterministic, versioned outputs and efficient lazy lookups. Preload likely detail data when justified. Avoid downloading the complete research ledger at startup. Keep large source lists responsive and protect against stale responses after fast navigation. Distinguish loading, partial failure, empty filtered results and confirmed lack of a current path.

Implement a repeatable audit, incremental refresh, clean rebuild and rollback. Detect changed sources, wiki revisions, new IDs, updated rates and recipes, renamed entries, missing pages, returning events and silently removed methods. Reopen dependent reviews when relevant evidence changes, including downstream recipes. Preserve previously validated data on retrieval failures and expose freshness. Never pass an old check off as a new online review. Run reconciliation on scheduled refreshes and release candidates. Separate reproducible tests against pinned evidence from live source checks. Verify the release cutoff against current online revisions and rerun any affected work before sign-off.

## 10. Track and prove the entire result

Maintain the existing versioned repository tracker and development-only dashboard. Integrate the detailed ledgers into it. Keep per-item, per-source and per-route queues with pending, active, blocked, disputed, corrected, independently reviewed, tested and released states. Record owner, relevant revision, exact unresolved claims, supporting links, failing case, last validation, evidence and next action. Make the dashboard searchable by item, category, missing source check, provider, failed field and reason. Keep it out of production.

Plan work in durable batches. Establish the baseline and independent external inventories, implement the two end-to-end examples, prioritize heavily reused resources and uncertain identities, then complete every family and the long tail. Checkpoint exact IDs, online review results and remaining obligations so another agent can resume after interruptions. Reserve independent verification for every batch. A research agent's completion message cannot close a batch without its underlying evidence.

### Acceptance tests that must fail when data is wrong

Deliberately introduce these faults in isolated test fixtures. Demonstrate the appropriate check fails with the exact affected ID or source row, then restore valid fixtures and rerun.

1. Remove one method from an otherwise valid multi-method item. Remove a less common node, an alternative payment and one refinement while preserving another route from each family.
2. Omit an entire source section or an entry with no previous route. Introduce an unmatched alias or change a slot's stage without changing its name. Replace one method with a duplicate so the total count stays constant.
3. Give two variants each other's rewards. Assign a blueprint chance to the finished item. Treat a minimum balance as a charge, a reusable blueprint as consumed or a limited quest as repeatable.
4. Change a probability by a factor of 100, double-apply a conditional roll, replace an unpublished value with certainty, or collapse distinct identical-looking reward slots.
5. Substitute a generic page, unrelated citation, stale revision, guessed URL, blocked wiki response or unreviewed label for real evidence. Delete one mandatory source comparison from a previously certified item.
6. Drop one branch from a recipe, add a self-funding cycle, overallocate one shared ingredient, or suppress a vendor alternative during grouping.
7. Treat a vaulted relic as currently farmable, hide an owned relic's valid opening path, recommend an expired event or show a vendor as present on stale live data.
8. Leave a route in the generator while losing it in the shipped bucket, a rejected lookup, default filter, collapsed section or mobile layout. A green backend test must not mask a missing player-facing method.

### Exhaustive data and browser verification

- Compare exact expected, normalized, indexed, deployed, rendered and eligible route sets per identity. Validate every recipe edge, field and evidence relationship, including rejected and historical candidates. For planner inputs, require the exact eligible subset with reasons for excluded routes. The player may see a shorter ranked recommendation if they can inspect all candidates. Test both directions from item to source and source to item.
- Traverse every entry and every applicable route in the actual production-equivalent UI. Exercise every affected link, button, dropdown, field, state, drawer, disclosure, filter and repeated row. Open nested records, expand every group, exercise virtualization and pagination, and compare the visited IDs with the independent expected set. Verify source destinations against retrieved evidence. Deduplicate external retrievals to avoid flooding providers. Use locally replayed evidence in repeated browser runs.
- Run the full matrix on desktop 1440×900 and touch mobile 390×844 in Chromium and WebKit, both themes. Include existing browser projects and desktop Firefox. Test 320 CSS-pixel reflow, additional phone and tablet sizes, landscape, breakpoints, zoom, keyboard-only and assistive technology. Use physical devices when available and label emulation honestly. Inspect actual before and after screenshots for every affected layout, state and interaction pattern.
- Use isolated synthetic profiles for signed-out, new, returning and advanced players. Test zero, unavailable and sufficient inventory, thresholds just below and at requirements, partial recipes, expired and returning offers, unknown progress, owned relics, resets and simultaneous goals. Verify no destructive actions against production data.
- Benchmark the full production build with cold and warm caches, constrained mobile and desktop, large profiles and very long route lists. Use at least 30 paired runs per performance scenario. Report p50, p95, worst case, transfer and parse cost, memory, long tasks, first useful content, full alternatives and navigation back. Preserve stricter existing budgets. Target p95 input feedback within 100 ms, settled local filters within 200 ms desktop and 300 ms mobile, and warm detail navigation within 250 ms desktop and 400 ms mobile. Detect apparent speedups caused by missing data.
- Run applicable source, tracker, schema, generation, type, lint, build, size, production isolation, unit, integration, farming, Codex, browser and release checks. Use `npm run` with the current equivalents of `audit:acquisition-validation`, `audit:unknown-sources`, `audit:farming-obtainability`, `audit:farming-availability`, `validate:sources`, `validate:farming-production`, `validate:farming-recommendations`, `verify:codex-records` and `verify:tracker`. Run relevant exhaustive suites explicitly. At review time the default `npm test` excluded exhaustive-tagged tests. Add enforceable checks for the new online evidence and completeness requirements.
- Shard work deterministically. Save the tested candidate, data and evidence fingerprints, browser, fixture, expected cases, executed cases and results. Reconcile the union of all shards. A sample, skip, timeout, unreviewed diff, stale result or inconclusive run contributes no passing evidence.

## 11. Release decision and final report

Publish exact counts overall and by category, route family and source. Report separate measures for items with at least one method, items with **all** methods verified, explicit noncurrent outcomes, source checks completed, field coverage, source slots reconciled and UI cases passed. The first measure is diagnostic only. Report all three required online check totals separately and distinguish positive matches, researched absences and failed checks. Use exact counts before percentages.

Require all of the following on the integrated candidate.

- Every expected canonical ID has completed online checks against all three source families. Every candidate route has a documented outcome. All real methods and applicable variants are reachable in the product.
- Zero unknown acquisition mechanisms, assumed routes, unresolved identities, unexplained source omissions, unsupported exclusions, missing required checks, unresolved material conflicts or unreviewed quarantined cases.
- Zero invented values, duplicate opportunities, missing published details, incorrect availability claims, lost recipe branches or unaccounted differences between evidence, build and UI. List genuinely unpublished ancillary values and their research separately.
- The entire required verification matrix passes. Performance, accessibility, existing behavior, clean refresh, failed refresh recovery, protected deployment and rollback are proven. No release is justified by an earlier audit's passing status.

Deliver the implementation, durable research ledger, complete comparison reports, reproducible commands, source links, before/after examples, screenshots, performance results, review record and release evidence. Give me a short summary of what was missing, what changed, what now prevents regressions and the real remaining counts. Report the PR, tested revision, deployment and rollback status accurately.

Follow the protected PR process and existing release authority. When automatic release is authorized, merge and deploy only after all agreed gates pass. Verify the deployed version, data fingerprint and high-risk journeys live on desktop and mobile, including both worked examples. Rehearse restoring the prior complete release and verify recovery if needed. Keep live checks read-only.

**Do not declare this work complete while even one legitimate catalog entry still has an unknown acquisition mechanism or one documented method is missing.** If required evidence is genuinely inaccessible after all permitted alternatives, state exactly what remains unverified and keep the assignment open. Continue every other available task. Present no assumptions as facts.
