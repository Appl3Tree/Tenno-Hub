# Tenno-Hub | Reopen the acquisition audit and prove every player-facing claim

Work in [Appl3Tree/Tenno-Hub](https://github.com/Appl3Tree/Tenno-Hub). This is a corrective implementation, data research and release assignment. Act as a senior engineer responsible for data quality, an experienced Warframe player who knows how each reward is actually obtained, a product designer and an independent QA lead. Complete the work in the app and its data pipeline.

**The previous acquisition sign-off is invalid for this assignment. Reopen every item.** An old passing status carries no credit toward the new individual review. Keep the prior records for comparison, investigation and regression testing. Preserve valid data when fresh evidence confirms it. The old work does not determine what you are allowed to discover.

The immediate failure is Primed Blunderbuss. The larger failure is that an automated rule could invent an acquisition, decorate it with unrelated links and then certify the result as independently reviewed. Fix the conditions that allowed this. A one-item exception, a new path blacklist, a renamed status or a larger set of sample screenshots cannot complete this assignment.

## 1. What I expect as a player

Before telling me how to get anything, establish **whether this exact item was ever issued to players**. Then establish what I can do about it today. For every real collectible, give me every legitimate path, the reward form and the details I need to act on that path. If I cannot obtain it now, tell me precisely why, what used to award it and whether I can use something I already own.

A mobile companion repository, Public Export row, datamined card, internal path, translated name, artwork, stats, compatibility rule, market slug or wiki mention proves only what that record actually says. A fully implemented asset can exist without ever reaching a player. An item absent from the official drop tables can still be a real login, quest, vendor, puzzle, mail, bundle or other reward.

**Zero unknowns means doing the research until each case is resolved.** A missing answer is a visible failure in the internal tracker. It never authorizes inventing a method, assigning retirement, suppressing a legitimate item or relabeling the case as complete. Stop publishing a demonstrably false instruction immediately in the candidate. Keep unresolved work open while finishing every independent task.

## 2. Reproduce the findings before changing the baseline

The review covered [commit 87132c2](https://github.com/Appl3Tree/Tenno-Hub/tree/87132c255f4e281829244c729d9f3a34a1b51af2) and the deployed build showing that revision. Use the current checkout and identify any differences. Pin code, upstream snapshots, build artifacts, release version and timestamps. Preserve failing examples before regeneration. Do not revert subsequent work.

### Primed Blunderbuss

Open the [Codex search](https://appl3tree.github.io/Tenno-Hub/#/codex?q=Primed%20Blunderbuss), inspect the exact record, then open **How to Get**. Compare the player view, item definitions, generated entries, claimed source checks and actual passages. The recorded paths are distinct.

| Object | Catalog ID under review |
| --- | --- |
| Standard Blunderbuss | `mods:/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod` |
| Blunderbuss (Flawed) | `mods:/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner` |
| Primed Blunderbuss | `mods:/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert` |

The last dossier displayed **Flawed Mod Variant** and sent players to Iron Wake for Credits. The generated status was `auto-granted`. Its DE locator reported zero matches. Both wiki links pointed at generic Mod acquisition text. Its entry had zero shipped routes, no recipe, zero independent opportunities, no decision IDs, a research review count of zero and `queueState=independently_reviewed`. The reviewer field identified `ThreeSourceLedgerEngine/v1`.

The same dossier advertised a verified Vanilla introduction on 2012-10-25, a trade flag, a market link and goal controls. The canonical inventory recorded the item as untradable. A link labeled **Official Warframe News** led to a wiki page. Review every layer of that chain. Fixing the sentence alone leaves the player with several other reasons to think this item exists as collectible gear.

Use these starting references and independently check for subsequent changes up to the current game build.

- [DE Update 30.5](https://www.warframe.com/en/patch-notes/pc/30-5-0) mentions Primed Blunderbuss conditionally in the Critical Deceleration change. That mention does not announce a release.
- [DE Update 34](https://www.warframe.com/en/patch-notes/pc/34-0-0) documents the Flawed Mod storage site. Membership of the exact variant requires its own evidence.
- The [official drop tables](https://www.warframe.com/droptables) returned the standard name and no exact Primed match during this review. That answers one source question. It cannot establish the entire release history.

Treat the owner report that Primed Blunderbuss was never issued as a high-priority correction. Unless there is affirmative evidence that this exact variant was subsequently distributed, keep it out of the playable collection and all actionable recommendations. Preserve its identity for diagnosis and saved references. Never fabricate a date, a standard Mod drop, an Iron Wake offer, a Baro rotation, a trade route or a retired status. If evidence supports only “no public release verified,” keep that distinct from a documented cancellation. A later confirmed release should promote this exact record with its real date and methods.

### Fifteen further live examples

The following observations, together with Primed Blunderbuss, came from opening 16 individual **How to Get** panels on the deployed build. Reproduce each one. Establish current facts independently before implementing corrections.

| Other records | Observed behavior | Required investigation |
| --- | --- | --- |
| Primed Fury, Primed Vigor, Primed Sure Footed | All three received the Iron Wake text. Their cited wiki locations were rank-zero stats rows. | [DE Update 36](https://www.warframe.com/en/patch-notes/pc/36-0-0) identifies these as Daily Tribute milestone rewards. Establish each exact choice pool, milestone, exclusion of previously chosen options, current restrictions, trade rules and any later changes. Protect these real Mods against a blanket `Expert` exclusion. |
| Primed Charged Chamber, Primed Fast Deflection, Primed Electrified Barrel | All three received the Iron Wake text. The first linked to Primed Chamber's stats. | Investigate each separately. Compare the Expert rifle record with `/Lotus/Upgrades/Mods/Rifle/EventSniperReloadDamageMod`. Confirm any alias or distinct identity from evidence. Never infer the same release outcome for all three. |
| Magnetic Might | Marked retired and trade-only, citing stats. | [DE Update 38](https://www.warframe.com/en/patch-notes/pc/38-0-0) documents The Hex quest completion inbox reward. Verify first acquisition, availability for repeat players, replacement mechanisms and any changes. Distinguish a one-time grant from the ability to trade spare copies. |
| Agility Drift, Coaction Drift, Cunning Drift, Endurance Drift, Power Drift, Speed Drift, Stealth Drift | Each was described as obtainable only by player trading. | Investigate each of the [seven Lua challenge rooms](https://gamers.wiki/en/games/warframe/guides/warframe-lua-halls-of-ascension-find-and-solve-all-7-tests). Verify the room-to-reward mapping, node eligibility, discovery, completion, claim step, repeatability and alternatives. Check Collaboration and Coaction specifically. Verify the distinction between a room spawning and the reward after solving it. |
| Adarza Claws | The results identified a companion weapon. The dossier called it a tradable companion precept Mod. | [DE Update 37](https://www.warframe.com/en/patch-notes/pc/37-0-0) describes separate Beast weapons. Confirm the exact parent, grant conditions for new and existing owners, trade and mastery behavior. Review every comparable weapon or precept. |

Also protect genuine Flawed Mods, regular Blunderbuss, released Primed Mods outside this set, genuine trade-only cases, removed items that existing players still own, and the existing Judgement Points and Citrine regression journeys. Do not assume a verified status for a sibling or a valid acquisition for a similarly named reward.

### A worked example of the evidence standard

For Magnetic Might, record the pistol Mod's exact ID, the Update 38 quest reward passage, the requirement to finish The Hex, the delivery channel and the update to which that source applies. The passage can establish that a quest route existed. It cannot by itself establish the current replay rules, that this is the only route, the terms of a replacement purchase or the trade status. Look up each remaining fact separately. The live stats citations can stay attached to verified statistics. They cannot carry the acquisition claim.

## 3. Establish exactly how much needs review

Rebuild the starting inventory from the checkout. These counts describe the pinned revision. Never hardcode them as acceptance targets.

| Observed set | Count | What to do with it |
| --- | ---: | --- |
| Canonical entries | 25,475 | All carried `independently_reviewed` and the same engine reviewer. Reopen every one, including wrappers and inherent records. This field alone cannot tell us who else inspected them. |
| Acquisition-bearing entries | 24,509 | Prove release, completeness and correctness for every entry, even those with substantial direct routes. |
| Inherent/base entries and redirected wrappers | 903 and 63 | Reprove the unlock or exact identity mapping. Incorrect categorization here can erase real acquisition work. |
| Internal exclusions and aliases | 2,253 records and 4,988 aliases | Inspect each decision, including false exclusions, double counting and alias leakage. Keep raw and canonical counts separate. |
| Iron Wake message | 442 runtime IDs across 221 game paths | Each path had paired `items:` and `mods:` records. Of those paths, 102 Beginner and 7 Expert appeared in the canonical acquisition set. The other 79 Expert and 33 Intermediate paths were excluded internally. Check their runtime reachability and membership individually. |
| Acquisition-bearing entries with a disposition, no shipped route and no shipped recipe | 10,268 | Verify every fallback. Compare actual data to what the ledger claims was shipped. |
| Subset with no recorded independent opportunity, current or historical | 10,220 | This is the first large review queue. These flags do not establish that all 10,220 descriptions are wrong. The other 48 still require review. |
| Production route IDs flagged as extra by the comparison | 11,238 | Compare each against primary facts. Prove valid discoveries, mismatched identities, omissions by the independent discovery process or erroneous routes. |
| Recorded conflicts and quarantined routes | 272 and 541 | Inspect the evidence for each disposition again. Recheck resolved as well as open cases. |

The optional CSV at `/tmp/TENNO_HUB_ACQUISITION_REVIEW_QUEUE.csv` captures the 10,220 IDs, with the 16 live observations first. It records the suspect baseline, including its inaccurate language. Treat it as a starting work list only. The group column assigns each row to one priority group, so counts overlap with other criteria. Join by `canonical_id`. If the file is absent, regenerate it immediately from the repository. The assignment is self-contained.

Reproduce that queue from `scripts/data/acquisition-verification/entries.v1.json.gz` by selecting `acquisition_bearing` entries with `independently_reviewed`, empty `productionComparison.shippedRouteIds`, false `hasShippedRecipe`, non-null `shippedDispositionStatus`, empty `independentOpportunityIds` and zero for both opportunity counts. Join `public/data/acquisition-dispositions.v1.auto.json.gz` by exact canonical ID. Use the pre-change revision to reproduce the old result. For the new review, retain pending, disputed and excluded rows as well. Reconcile deleted and moved IDs explicitly.

Two additional integrity checks need investigation at that same commit. The ledger's recorded SHA-256 for the compressed disposition file began `aedca4b6187f` while the checked-in compressed artifact began `c4559bf0fe67`. Comparing exact canonical keys in the queue also found 32 quest entries with ledger status `inherent` and runtime status `auto-granted`. Check generation order, overrides, compression and alias precedence. A byte mismatch alone does not identify a content difference or its cause. Establish both the actual file hashes and the semantic differences.

## 4. Repair the verification process before running it again

Trace each failure all the way from the incoming record to what a player sees. Add failing tests first, then fix source data, identity resolution, generation, runtime consumers, validation and dashboards. The following are inspection points in the reviewed revision.

| Implementation | Failure to reproduce and close |
| --- | --- |
| [Codex identity rules](https://github.com/Appl3Tree/Tenno-Hub/blob/87132c255f4e281829244c729d9f3a34a1b51af2/scripts/generate/generateCodexReleaseIndex.ts#L297-L303) and `scripts/auditCanonicalAcquisitionScope.ts` | A name beginning with Primed can survive an Expert duplicate filter. Use release evidence to decide whether a real collectible exists. Review all inclusions and exclusions built from names, tiers or paths. |
| [Iron Wake rule](https://github.com/Appl3Tree/Tenno-Hub/blob/87132c255f4e281829244c729d9f3a34a1b51af2/scripts/lib/reconcileCatalogAcquisitionCoverage.ts#L982-L990) and [final fallback](https://github.com/Appl3Tree/Tenno-Hub/blob/87132c255f4e281829244c729d9f3a34a1b51af2/scripts/lib/reconcileCatalogAcquisitionCoverage.ts#L1210-L1234) | A path suggests a shop. A tradable flag can trigger trade-only. A final branch can invent retirement. Restrict these signals to research leads. Review **every** rule in `buildRuntimeAcquisitionDispositions`, including curated overrides, redirects and broad cosmetic, fishing, companion, scan, mission and Arcane defaults. |
| [Wiki evaluation](https://github.com/Appl3Tree/Tenno-Hub/blob/87132c255f4e281829244c729d9f3a34a1b51af2/scripts/buildAcquisitionVerificationLedgers.ts#L2136-L2275) | Resolving a page, a Lua match, an excerpt or a parsed fact can yield `supports` without verifying the sentence being shown. Require exact entity, claim, context and cited passage to agree. Check all candidate pages for alternatives. Do not stop on the first title that resolves. |
| [Review assignment](https://github.com/Appl3Tree/Tenno-Hub/blob/87132c255f4e281829244c729d9f3a34a1b51af2/scripts/buildAcquisitionVerificationLedgers.ts#L4848-L4879) and [dashboard metrics](https://github.com/Appl3Tree/Tenno-Hub/blob/87132c255f4e281829244c729d9f3a34a1b51af2/scripts/buildAcquisitionVerificationLedgers.ts#L4935-L5037) | A non-placeholder disposition can satisfy coverage. Three checks without access failures can combine with no work recorded to count as fully verified. A summary function can increment UI passes. Replace these shortcuts with evidence-backed decisions, independent reviewer records and real browser results. |
| `scripts/buildIndependentSourcesToItemsInventory.ts`, `scripts/auditFullAcquisitionValidation.ts` and `scripts/auditCompleteAcquisitionVerification.ts` | Prove that the independent inventory can find opportunities absent from production and reject extra claims. Ensure a wrong but nonempty disposition fails. Keep discovery separate from product outputs, templated prose and the normalized joins under test. |
| `src/catalog/items/manualReleaseDates.ts` and [release fallback](https://github.com/Appl3Tree/Tenno-Hub/blob/87132c255f4e281829244c729d9f3a34a1b51af2/scripts/generate/generateCodexReleaseIndex.ts#L1709-L1723) | A date matching a real patch can become a verified introduction. An update existing on a date does not prove this item launched with it. Audit every exact date inferred this way. Distinguish asset appearance, mention, reissue, change and first public release. |
| `src/components/acquisition/itemAcquisitionMethodsLoader.ts`, `src/domain/items/itemAcquisitionDispositions.ts` and `src/pages/SearchDetail.tsx` | Check what appears with zero direct routes, active filters, aliases and load errors. Trace header and detail trade flags, market links and goal eligibility. In `formatEvidenceLinkLabel`, the broad `warframe.com` comparison runs before the wiki check. Classify parsed origins and source types accurately. A wiki link must never appear to be an official announcement. |

Disable any pathway that lets a guessed production description serve as independent evidence for itself. A rule may identify records to inspect. An exact, versioned list of items in a verified reward pool can establish membership. A formatting template may present verified facts. A template alone supplies none of those facts.

## 5. A genuine individual inspection for every record

Use separate queues for discovery, challenge, resolution and product verification. You may orchestrate agents with disjoint ID ranges and a shared schema. Each individual item requires a recorded first inspection and a distinct independent check. Keep reviewers separate from the generator and from the person or agent that proposed the finding. Never label generated results as manual inspection, human approval or independent review.

### Pass A. Establish the facts without using Tenno-Hub's answer

For each raw identity, alias and canonical record, supply the researcher with the ID, raw name, variant, source identifiers and version scope. Withhold production conclusions, generated advice, previous “verified” flags and suggested remedies until the researcher has recorded an initial finding. Separate the seed examples already seen from the blind cases. If the worker has seen a prior result, say so and obtain a fresh independent check.

1. Resolve exact identity, reward type, standard versus special variant, historical names, localization, spelling and true aliases. Check similarly named entries deliberately. Keep blueprint, built gear, component, relic, consumable, mod, skin, ability and engine template distinct.
2. Establish whether players ever received it. Record first verifiable distribution, update or supported time range, platform restrictions and any end or return dates. Distinguish announced, implemented internally, test-only, publicly released, temporarily unavailable, discontinued, replaced and never confirmed. Document the reason for each exclusion. Missing evidence cannot prove permanent nonexistence.
3. For **every canonical ID**, perform explicit online checks against the [DE drop tables](https://www.warframe.com/droptables), the [Warframe Wiki](https://wiki.warframe.com/) and the [Fandom archive](https://warframe.fandom.com/). Read relevant acquisition text, actual rows, alternate methods, linked source pages, notes, patch changes and exceptions. Verify questionable exclusions using the same sources. Record which provider actually covers the claim. A site with no coverage still requires a documented check. Only sources that actually contain the relevant fact can support it.
4. Follow evidence beyond those three for every incomplete, ambiguous or disputed claim. Search DE patch notes, official reward announcements, official forum posts, complete vendor offerings, event schedules, in-game evidence with a verifiable date, current specialist references and historical archives as needed. Separate developer statements from player speculation. Look for later changes before declaring an old description current.
5. Build the expected acquisition list from the item outward, then independently from sources back to awarded items. Search for a second route after finding the first. Check what is awarded, what the player does, where, when, gates, cost, amount, mode, rotation, repeatability, historical context and exceptional cases. Explicitly test the strongest plausible competing explanation.
6. Record a concise item-specific conclusion, the exact supporting location for every material field, rejected alternatives and why they failed. Each item must have its own meaningful decision. A loop copying one conclusion to a group does not perform individual inspections.

Use permitted APIs, current snapshots with confirmed online revisions, direct links and respectful caching. A full provider table can be collected once per revision and indexed. Every ID still needs its own exact match or a reproducible negative search. Record blocked access, missing pages and parsing failures separately. Continue research using other legitimate sources. Never manufacture a successful check or treat an inaccessible source as empty. Keep a required check open until adequately performed.

### Pass B. Challenge every result independently

A second reviewer reconstructs the identity, release decision and expected route list for the same ID from the underlying sources before comparing outcomes. Reopen the actual evidence and verify each cited passage. Two workers consuming the same generated classification or two sites mirroring one original table do not constitute independent corroboration. Track upstream lineage. Never describe participation by an agent as a human sign-off.

For every record the reviewer must answer these questions in concise, auditable form.

- Could the evidence belong to a different variant, reward form, platform, game build or item with a similar name?
- Does each source actually say what the app tells the player to do? Is the claimed reward the output, a required input, a parent item, or just mentioned nearby?
- What other route, exception or current source might contradict the conclusion? What was checked to rule it in or out?
- Would a player following the instructions today receive this exact item? What would change for an eligible returning player or someone holding an old relic or blueprint?
- Are the source labels, dates, availability, prerequisites, costs, percentages, restrictions, acquisition text and player actions mutually consistent?

Reconcile the two findings with the existing database and live product **after** recording the independent answers. Resolve discrepancies through primary evidence. Require distinct review receipts on agreements as well as disputes. A third specialist should resolve conflicting identity or release decisions where feasible. A reviewer who cannot substantiate a claim must reopen it. Never let the same unattended code path issue, approve and certify an assertion.

### What a review receipt must contain

Each receipt must be inspectable in the development-only dashboard, machine-readable in the repo and keyed by canonical ID, variant, scoped claim ID and applicable revision.

- Exact entity, raw IDs, aliases, inclusion decision, release evidence, eligible platforms and time range.
- Each claim with its own value, unit, method, source ID, context, effective dates, evidence references and review status. Give different IDs to separate offers or payout slots.
- For each provider, store URL, final target, revision, access date, content fingerprint, section and precise locator. Use a minimal permitted excerpt or structured field values sufficient for a reviewer to reproduce the finding. Record limitations, query terms, redirects and provenance. Avoid distributing full articles.
- Distinguish supporting evidence, contradiction, historical-only support, identity-only evidence, descriptive stats, no matching record, outside scope, missing article and failed retrieval. A stats row can support a stat. A zero-match DE lookup can support an absence in that table. Neither supports an Iron Wake purchase.
- Separate initial finding, independent review, conflicts, decisions, reviewer identities and timestamps. Include before/after values, affected consumer list, automated assertions, browser evidence, release fingerprint and the exact remaining issue, if any.
- Record the version of each input and extraction rule. Invalidate dependent certificates when facts, identity, aliases, relevant upstream sections, eligibility rules, transformations or displayed claims change. Build the evidence from actual reads. Never generate plausible evidence strings from the desired result.

Keep separate counts for collected, parsed, exact identity matched, claim substantiated, independently checked, disputed, fixed, rendered, visually inspected and released. A populated URL, status label, screenshot, matching word, successful request or a passing test count cannot substitute for a different stage.

## 6. Make the app answer the right question

### Model real acquisition methods

For a released item, discover the union of all valid paths. Normalize each path as an actionable way to receive a specific output. Track restrictions and current availability independently of release history, ownership, mastery eligibility and trade eligibility. Never hide an alternative because it is expensive, rare, time-limited, less efficient, purchased or missing from the player's current account.

| Source family | Minimum evidence to resolve for the exact item |
| --- | --- |
| Missions, enemies, bosses, containers, bounties and events | Node or location, variant, mode, enemy or cache type, rotation, stage, payout slot, amount, prerequisites, trigger and conditional odds, bonus rules, active window and repeatability. |
| Relics, Prime Resurgence, refinement and reward choices | Distinguish acquiring a relic, opening a relic already owned, selection of a part and building the final item. Verify each relic and refinement, rotation, current source and alternative. A vaulted source can coexist with a usable owned relic. |
| Vendors, standing, shops, exchanges, guarantees and alternate currencies | Named seller, hub, menu, offer, required rank, all simultaneous costs, bundle contents, limits, current or rotating availability, unlocks and replacement purchases. Validate exact membership before applying any shared shop description. |
| Quests, inbox deliveries, Daily Tribute, junctions, puzzles, challenges, scans and progression | Named quest or activity, exact objective, qualifying conditions, selection pool, claim or delivery step, one-time versus repeatable behavior, replay effects, duplicate or replacement options and equivalent grants. |
| Crafting, research, conversions, resources, gathering and companion equipment | Distinguish blueprint from finished product, item versus ingredient, exact parent or location, species and size, required tools, recipe outputs and quantities. Verify recursively to actual reachable starting sources. Reject circular explanations. |
| Cosmetics, codes, bundles, promotions, platform entitlements, real-money purchases and retired rewards | Verify distribution, bundle or membership, platform, dates, original issue, reissues, region, redemption and current access. Require positive evidence before calling something a Market item, exclusive or discontinued. |

Keep the established player-trading policy. Verify whether this exact form can be traded. Omit player trading as a routine farming recommendation. Only show a trade-only route after proving both that transfers remain possible and that all other legitimate acquisition paths have ended. An NPC exchange is a separate method. A stock flag or a single missing table row cannot establish exclusivity.

### Product behavior

- Use one versioned source of truth for release status, availability, identity, tradability and acquisition claims. Keep independent verification expectations separate. Generate player instructions and citations from the same validated fields. Model a sale as a purchase, a puzzle as a reward and a grant as a grant. Preserve conditional amounts, rates, guaranteed thresholds and historical restrictions.
- Keep confirmed unreleased and internal records out of ordinary Codex browsing, collectible counts, patch additions, missing and mastery views, goal creation, shopping links, farming recommendations and build optimization. Check category pages, aliases, variant switches, autocomplete, shared links, exports, offline caches and direct ID lookups. Do not silently remove real retired collectibles or erase saved goals and loadouts.
- For legacy links or existing saves referencing a non-playable record, show a concise explanation and preserve the original identity. Do not substitute another Mod, mutate quantities or send the user to an invented acquisition. Permit diagnostic access in development. Keep unresolved release questions distinct from confirmed internal records. A verified released item with disputed details stays visible with its supported facts.
- Keep player copy useful. Start with what the player can do now. Show location, steps, costs, gates and reward form beside each route. Place history, contingencies, exact odds and source details where they are easy to expand. Expose every valid alternative. Link each factual claim to the relevant passage or row. Keep negative checks and engineering logs in the development dashboard.
- Reconcile the Codex, Mods, Arcanes, Inventory, search results, Dossiers, Goals, Requirements, Star Chart, vendor views, Farming Planner, Relic Planner and Build Planner. Verify generated candidates and optimizer recommendations, including saved and imported builds. A hidden card can still be an invalid dependency or recommendation.
- Ship the validated default dataset with the app. No required user imports, private data collection, runtime wiki crawling or per-card third-party calls. Keep research artifacts out of the player bundle. Preserve existing fast search, touch controls, image coverage, patch filtering, account privacy, save compatibility and offline behavior.

## 7. Make it impossible for this failure to pass unnoticed

### Demonstrate that the validators can reject bad answers

Write isolated mutations against independently established facts. Record the expected failing check, affected ID, claim and actual failure. Run the real release checks on corrupted fixtures and prove they reject each error. Restore the valid fixture and prove it passes. A validator that always fails is just as ineffective as one that always passes.

1. Give Primed Blunderbuss the Iron Wake text, a zero-match official lookup and two generic wiki URLs marked supportive. Fail the identity, acquisition and evidence checks even though every field is populated.
2. Change that false method to Baro, trade-only, a guaranteed grant, a generic enemy drop or retired. Reject every unsupported replacement. Add a hypothetical future release in a separate fixture with sufficient evidence and prove the new distribution is recognized without code changes.
3. Remove all Expert records. Fail because genuine Primed login rewards and other released variants disappear. Transfer standard or Flawed Blunderbuss data to the Primed ID, and move Primed Chamber stats onto a similarly named record. Reject both joins.
4. Keep a correct acquisition sentence but swap its citation for a rank table, related item, category overview or negative lookup. Fail the evidence check. Reverse the experiment with a real citation and an incorrect cost, milestone, stage, date or reward form. Resolve actual evidence content instead of checking link presence.
5. Give Magnetic Might a tradable flag and omit the quest. Mark all Drift Mods trade-only. Swap the Power and Collaboration rewards while preserving counts. Classify Adarza Claws as a precept. Each must fail for the appropriate item and reason.
6. Remove one valid route from a multi-source item, add an invented alternative, duplicate a payout, collapse two valid reward slots, alter a quantity, confuse per-roll with per-mission chance or report an inactive offer as permanently gone. Compare exact identities and values in both directions.
7. Preserve a correct source while introducing a false release date, mislabel a wiki URL as official news, resolve an alias to a wrong parent or make a trade badge contradict verified eligibility. Fail even when acquisition prose is accurate.
8. Delete an individual review receipt, duplicate an unrelated receipt, give both passes the same automated signer, leave one provider unread, promote an access error to no-match, present mirrored evidence as independent or change the upstream snapshot. Invalidate dependent passes and reopen the affected cases.
9. Change only the DOM behavior. Hide the final alternative behind a broken control, leave a stale label in a virtualized row, let an ineligible ID enter bulk goals, or make the optimizer recommend a suppressed item. Keep normalized data correct. The browser and integration gates must detect the problem.
10. Supply a mismatched release artifact, a stale browser result or an aggregate with one omitted ID offset by a duplicate. Fail reconciliation even when every displayed percentage rounds to 100%.

Derive expected facts from independently reviewed evidence. Compare expected, generated, shipped and reachable sets of claim IDs as well as item IDs. Report missing, extra, duplicate, contradictory and field-mismatched claims separately. Apply the same scrutiny to items with many existing methods, to those with no methods and to exclusion decisions.

### Individual browser inspection is mandatory

In the reviewed revision, `scripts/e2e/verifyAcquisitionVerificationMatrix.mjs` exercised five distinct named acquisition examples alongside retries, layout and cross-page checks. Its saved report recorded ten passing configurations. Those results demonstrate the tested journeys only. The ledger's programmatic `uiCasePassed` is a different kind of check.

1. Build a test manifest from the independent catalog. Enumerate every expected record and every applicable presentation, including controls that should be absent. Each manifest row must end in a reproducible result. Include legitimate exclusions, legacy links and aliases as negative cases.
2. Run the production build in Chromium and WebKit on desktop and touch mobile, both themes. Check narrow 320-pixel layouts, typical phones, tablet, landscape, large desktop, keyboard operation, zoom, contrast, focus management and accessible names. Add physical devices when available. Keep the existing Firefox and broader project checks.
3. For every individual item, actually render the correct dossier, verify its ID, open **How to Get**, expand every method and evidence section, exercise every relevant control and field in every applicable view, and compare the complete rendered facts to the independent expected record. Resolve all citations against the reviewed revision. For direct navigation verify that the user reaches the claimed item or section. Use cached, independently verified link checks for repeated identical references instead of flooding providers. Verify actionable controls, restrictions, missing controls and return navigation. Use synthetic isolated profiles for all writes.
4. Capture per-ID browser receipts with candidate revision, data fingerprint, engine, viewport, theme, route, visible claims, source destinations, expected and actual assertions, interaction results and retrievable visual evidence. Review visual output for each ID using indexed captures and contact sheets at readable scale. Open ambiguous cases individually at full resolution. A screenshot saved without review is only a capture. Report actual visual inspection separately.
5. Include long lists, pagination, repeat names, data reloads, account switches, first acquisition versus reacquisition, missing permissions, current and expired events, empty results, slow or failed assets, offline recovery, stale caches and deep links. Ensure zero-result states never fall back to a different item's instructions.
6. Use deterministic resumable batches with an owner, anticipated IDs, completed IDs, failed IDs and evidence locations. Reconcile the union of all results against the complete test manifest on the final candidate. Sampling is useful during development. Final sign-off requires all applicable cases.

Measure cold and warm performance against the baseline on desktop and constrained mobile. Use at least 30 paired runs for search, opening an item, first useful acquisition content, expanding a large list and returning to results. Report median, p95, worst case, bundle impact, memory and long tasks. Correct regressions and honor existing budgets. Do not ship the review database in the initial payload.

## 8. Work tracking, authority and release gates

Start with a clean isolated branch based on current main. Preserve unrelated work and player data. Maintain the existing repository tracker and development-only dashboard with separate queues for identities, exclusions, claims, alternate methods, source conflicts, individual inspection, browser evidence and release. Give each issue an owner, affected IDs, severity, cause, correction, proof, next action and remaining count. Preserve a durable checkpoint after each batch. Resume exactly where review stopped.

Use focused agents for research, independent discovery, correction, accessibility and QA when available. Record the actual work each performed. Use `/skill:grill-me` for genuine product decisions that require the owner. Ask before removing a capability or changing hosting, privacy or cost. Correct proven false information autonomously. Avoid filler code comments, generated compliance prose, cosmetic-only workarounds and unrelated rewrites.

Keep existing build, lint, unit, exhaustive, tracker, release, data-integrity and deployment gates. Inspect the actual package scripts and dependency graph. In particular, exercise the acquisition scope audit, independent source inventory, normalized route generation, verification ledgers, full validation, completeness audit, incremental refresh, production browser matrix and benchmarks. Break the cycle where production output can endorse its own input. Demonstrate a clean rebuild from pinned inputs, stable repeated regeneration and parity between incremental and complete rebuilds. Bind the final report to the exact shipped artifacts.

**Completion requires all of the following.**

- Every input ID has a traceable, independently checked decision. No silent omissions, unverified exclusions, unresolved aliases, disputed release outcomes or unsupported trade-only and retirement claims.
- Every real acquisition and alternative has evidence for the correct item, form, context and material fields. No invented values, unexamined fallback descriptions, missing methods or unresolved contradictions. No unsupported “verified” label anywhere in the product.
- All 16 live examples have before/after evidence and permanent regressions. The entire catalog has individual review records and the full applicable browser manifest has passed. Every intentional bad fixture triggered the expected failure.
- Report distinct denominators and actual counts for raw records, aliases, canonical entities, released collectibles, internal records, excluded records, methods, claims, checks, independent reviews and rendered observations. Explain each movement since the baseline. Publish reproducible commands and a machine-readable list of every change with evidence.
- All required checks pass on the same candidate. No missing, skipped, stale, timed-out, flaky, failed or inconclusive required evidence. Continue independent work during blockers. Report exact remaining IDs and dependencies instead of declaring partial work complete.

Only after all gates and required reviews pass, use the authorized protected PR workflow to merge and deploy. Identify a tested rollback build first and document any known data defects it contains. Verify production revision, data hashes, cached and fresh loads, all 16 named journeys, the absence of newly invalid recommendations and valid nearby controls on desktop and mobile. Keep live checks read-only. Roll back and verify recovery on a release failure.

Finish with a short explanation of why the old checks passed, which claims changed, how many records were genuinely inspected, how the independent checks work and what would now fail if the original error returned. Include the PR, commit, release URL, evidence index, performance comparison and any real limitations. **No generated status can substitute for the individual inspection it claims to represent.**
