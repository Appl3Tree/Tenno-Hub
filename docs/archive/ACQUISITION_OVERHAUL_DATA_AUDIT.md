# Acquisition overhaul data audit

## Denominators

The baseline is `54eea79a168747c2e6124b9d162d778914f87c82`. The audit unions canonical catalog IDs with route rewards, inputs, item costs, relic inputs and recipe inputs and outputs. Categories overlap. Displayable inventory is a subset. Missing routes and failed dependency closure do not establish unobtainability.

| Measure | Baseline | Candidate |
| --- | ---: | ---: |
| Canonical identities | 24,550 | 24,550 |
| Displayable inventory | 5,998 | 5,997 |
| Routes | 46,588 | 52,040 |
| Recipes | 1,829 | 1,876 |
| Direct route identities | 5,167 | 9,136 |
| Recipe-only identities | 1,296 | 1,308 |
| Neither recorded | 18,087 | 14,106 |
| Unknown chance routes | 6,940 | 3,865 |
| Conditional chance routes | 4,704 | 8,807 |
| Unknown availability routes | 42,346 | 22,733 |
| Unknown prerequisite routes | 45,155 | 22,369 |
| Unrecorded quantity routes | 40,554 | 13,602 |

Qualitative dependency closure finds 594 permanent and 361 conditional paths at baseline, and 1,845 permanent and 491 conditional paths in the candidate. It follows recipe and relic dependencies and excludes unclassified or unavailable routes. It ignores quantities, balances, progression and live windows. These paths do not establish completeness.

## Current census

The generated \`progress-metrics.v1.json\` is the current census and contains overlapping category counts, source-family work statuses and measurements for all acceptance gates. The candidate currently has 24,555 identities, 988 verified dispositions and 23,567 unverified dispositions. There are 13,173 identities without a recorded method after excluding verified non-items. Exact-key duplicate groups are zero, with cross-source review still open. One strict published-probability lead has conflicting rolls. Route deltas include migrations and enrichment.

## Reconciliation

The exact-key duplicate detector reports zero groups. Semantic review remains open. The enemy resource crosswalk links matching parent and reward IDs. Official mod table fingerprints link complete distributions to exact WFCD parents. The named-mod crosswalk uses pinned names and paths.

Requiem IÃ¢â‚¬â€œIV retain owned opening and Palladino purchase routes. Eterna opening remains unresolved because the published 9.5% entries conflict with Update 42's equal-weight rule. Landing craft drops use consumed blueprint identities from the public export. The Foundry compiler adds recipes for landing craft components, legacy helmets and Eidolon Lenses.

Regional pickups carry tracked gates and retain unknown initial rolls. Pinned regional tables provide conditional selection rates where supported. Extractor methods distinguish observed Titan samples from unpublished exact probabilities. Market bundles, one-time Junction tasks and Conclave rewards are separate methods. Constellations mission and vendor routes retain their actual rewards and costs.

The six named Riven reward types now use the Wiki's internal paths. Tau Bits use the Credits balance at the official 1:1 rate while preserving the local display name. Narmer bounty outcomes retain separate quantities, stages and rotations from the official tables.

## Open work

The source queue contains 972 official records and 15 vendor diagnostics. It retains 8 blocked, 230 in-progress, 12 verified mission-local and 737 pending records. The official reconciliation's raw conflict count is 111 before scoped corrections. The largest remaining source family contains generic Region Resource rows. The item queue contains 24,550 identities, with 1,183 scoped field reviews and 3 guarded certifications. There are 23,467 pending and 161 in-progress identities.

Run the baseline and candidate versions of `scripts/auditAcquisitionOverhaul.ts`. Compressed item, route, source-gap and queue ledgers live in `scripts/data/acquisition-overhaul`. Reviewed fingerprints detect changed facts. Most availability, cost, quantity and prerequisite fields remain incomplete.

The verified non-item ledger contains 638 enemy and 281 Star Chart node entities. Each has an exact pinned upstream identity, a non-inventory flag and no reward, recipe or dependency role. These 919 records remain in the denominator. The source-gap ledger records eight blocked source records for two unresolved identities. Nine boss-specific joins preserve official outer rolls, documented regional selection and direct cell slots.
The regional source research ledger lists possible pools derived from pinned enemy region bits and node system indexes. These are research leads, with no inferred mission spawn or acquisition route. The official Index returns are represented as three risk-specific wagers. Cache bundles with different quantities remain separate routes.

The Conclave crosswalk checks identical official table fingerprints across seven map views and matches extra views by reward, rotation, quantity and chance. It retains 742 original route fingerprints and links them to 54 canonical opportunities. Variant Team Annihilation remains separate. The Salvage coverage checkpoint links all current source reviews and retains open questions.


## Relic opening reconciliation

The pinned WFCD relic definitions are checked against every scoped opening, with official evidence applied to the documented exceptions. The legacy crosswalk retains original route fingerprints for 96 Vanguard views and 48 Lith G12 views. Lith G12 has two catalog paths with identical named reward tables and shared market identity. Both paths remain in the owned relic index. Meso D1 retains both Forma slots with quantities supported by the Forma Wiki. The official rows label both slots 2X, so their original labels and probabilities remain documented in the correction evidence.

The scoped opening check reports zero exceptions. This count covers opening only and does not certify how each relic is acquired today. Unverified acquisition methods and item-wide reviews remain open.

## Nitain and Wolf Beacon

The Nitain Wiki documents an evergreen five-unit bundle for 15 Nightwave Cred. The official drop table documents a 5% resource roll and 2.58% conditional selection for both Zealoid Prelate and Wolf of Saturn Six. The enemy crosswalk retains the original fingerprints and merges the duplicate source views. The Wolf Beacon is a permanent 50-Cred offering and the scoped Wolf route consumes one Beacon. Other Nitain alternatives remain under review.


Nitain has 14 cache routes linked to current node identities, four Ghoul bounty stage routes, and two historical Hallowed Flame cache routes. Seven published cache labels lack a current node match and remain open. Region access is a necessary condition for verified caches, with local unlocks unverified.

The two dated Nitain promotions retain their historical context. Seven event cache labels have no current node match and remain blocked.

## Rare-resource blueprints

The six exported resource recipes match the production recipe costs and reusable inputs. Three have documented Market purchases. The other three have an explicit Market exclusion and no verified acquisition, so their item records remain blocked.

## Forma identity and purchases

The canonical built Forma is labeled Forma. The linked store identity remains importable and is presented as the same inventory stock. The Market offers one built Forma for 20 Platinum or three for 35. The Foundry consumes one Forma Blueprint, one each of Morphics, Neurode, Neural Sensor and Orokin Cell, and 35,000 Credits over 23 hours. Other sources remain under review.

## Operational Supply

Thirty-two exact listings match the documented rank and both prices. Each purchase yields one item and costs Standing plus Credits. Nakak offers them during Plague Star. Four unmatched listings remain under review. The live event schedule is unverified.

## Forma container variants

The official source uses the same name for a guaranteed rare-container resource roll and the Lua puzzle container. The latter has a 25% resource roll with a 50% Forma selection. The reinforced container and both Zariman casks yield one Forma on opening. The puzzle and casks carry their respective quest gates. Ordinary rare-container location access remains unverified.

## Forma activity rewards

Void Surplus costs 50,000 Credits once per Baro visit and has a 10% chance of two built Forma. Cervantes requires all three caches. Sorties and Archon Hunts have daily and weekly claims respectively. Icebind rewards require a Frozen Key and access to Elite Deep or Temporal Archimedea. The Archon Hunt reward table lists three Forma at 2.5%; the general Forma page lists 3%, so the activity-specific table is used alongside the official three-Forma reward announcement. All 36 matching Operational Supply listings now have rank and price evidence.

## Forma progression rewards

Seven routes cover Teshin's three-Forma weekly offer for 75 Steel Essence, the one-time Hex reward, two Calendar prize variants, the Acrithis blueprint for 10 Pathos Clamps, and Daily Tribute blueprint and evergreen built rewards. Calendar selection weights remain unpublished. Daily Tribute blueprint quantity scales with login day. The Hex inbox claim state is untracked, so it remains unavailable for automatic recommendation.

## Market blueprint crosswalk

The pinned Public Export recipe prices agree with 169 existing Overframe Market records. Nineteen missing Market offers were matched to exact catalog identities and Wiki documentation for extractors, landing craft, Greater Lenses, antitoxins and gear. Greater Lens purchases require The Second Dream. Other unverified purchase gates remain unknown. The crosswalk establishes the Market offer, not completeness of each item's other sources.

## Revision-pinned Market evidence

The Market snapshot records 468 listings, 87 item infobox prices and five official purchase announcements paired with exact catalog prices. The Wiki Market index can lag individual item pages. The item page is used where the index disagrees with the current catalog and item evidence.

The Platinum crosswalk checks 329 matching WFCD prices and seven corrected prices. Five sentinel base records inherit the named inventory sentinel and are removed as duplicate purchases. The Machete listing is retained as historical. Its first acquisition can occur through Daily Tribute, with a later Simaris purchase for 100,000 Standing. The ownership condition remains partially modeled.

The snapshot records purchase facts only. Other item acquisition alternatives and progression gates remain subject to review.

## Omni Forma reward evidence

The official Arbitration, Temporal Archimedea, Descendia, Icebind and Void Surplus rows are guarded by exact labels and chances. Separate records retain the Calendar blueprint, clan initiative and Nakak purchase, and four retired reward contexts. The source-specific audit rejects altered values and preserves historical evidence. This scope does not certify every acquisition for either item.

## Regional source coverage

The mission reward catalog omitted current Star Chart nodes with regional pickups. The source registry now includes unique upstream ground nodes, including physical nodes previously labeled as cache views. The candidate gains 174 routes overall. Twelve new Salvage locations have scoped reviews. Wiki mission revision 2833077 corrects four legacy metadata records. The Naga migration retains the original route identifiers and records four changed review fingerprints. Source-specific drop triggers and complete access conditions remain unresolved.

## Regional enemy rolls

Sixteen enemy variants link their official 7% Region Resource trigger to pinned regional selection rates and quantities. The audit reconstructs all 64 routes and checks 64 scoped reviews. These routes retain partial access conditions and exclude Survival where the regional lists specify it.

The Uranus and Kuva Fortress variant pass adds 104 routes and scoped reviews. The 17 new Kuva Salvage sources retain a chained coverage fingerprint.

The faction pass adds 100 routes for 24 Arid, Vapos, Scrambus, Infested and Corrupted variants. Ten Salvage source reviews preserve the prior fingerprint.

Five Vapos Ranger variants contribute 20 routes with a 15% trigger. The five Salvage reviews preserve the previous coverage fingerprint.

The native-faction pass covers 122 enemy-region entries from 11 pinned Wiki lists. It adds 502 routes and 306 grouped reviews across 38 enemy identities. Fourteen Salvage sources extend the coverage fingerprint. Previously represented enemies and non-native faction contexts remain under review.

Four previously reviewed Grineer identities have 64 additional routes across Mercury, Ceres, Saturn and Uranus. Eight grouped reviews retain their prior records and fingerprints, and 32 new reviews cover distinct resource contexts.

## Regional source-gap coverage

The source coverage report links 118 of 710 official regional enemy source identities to documented routes. It retains unverified region-bit leads separately. Six additional source records move to in progress. No source is certified complete.

## Research Dante and Armatus

Eight official Armatus blueprint rewards now retain their exact rotation, probability, quantity and quest gates. Loid offers the eight blueprints, Riven Transmuter, two Captura scenes and Sanctum Simulacrum access at the pinned Vessel Capillaries prices. The one-time Simulacrum unlock remains claim-state dependent. Normal and Steel Path Demolishers yield 2Ã¢â‚¬â€œ4 and 5Ã¢â‚¬â€œ7 Capillaries respectively, without resource booster effects. Five ambiguous blueprint names were corrected. The 22 scoped reviews cover 24 routes and leave whole-item completeness open.


## Relic mission reconciliation

Matching official relic rewards now merge with existing mission reward tables as well as relic-location tables. This removes 2,210 duplicate node opportunities while preserving exact rotation, mode and event distinctions. The generator also removes 2,760 circular relic mission inputs. Other inputs remain visible and unverified access is retained where the source does not establish it. The candidate has no remaining duplicate node opportunities under the scoped comparison. Whole-item verification remains open.

## Bounty summary reconciliation

The crosswalk removes 326 category-only summaries covered by published stage-specific bounty rolls. Each target retains its exact item, source, rotation, quantity and stage. The Nano Spores Orb Vallis review retains its three published stages and records the superseded summary in its review migration.

## Laboratory and Nano Spores review

Four unsupported legacy Conclave resource entries are excluded against the complete official Variant Team Annihilation rotation. AlbrechtÃ¢â‚¬â„¢s Laboratories use their own resources; the documented Eximus exception is represented separately with unknown selection and yield. The Nano Spores ledger links 102 current sources, with remaining questions open. Sixteen earlier reviews retain their original facts in a migration.

## Acquisition source checkpoint

Variant Team Annihilation now uses its own published resource quantities and chances. Alloy Plate and Ferrite have scoped source ledgers. The current ledger contains 2,527 field reviews covering 2,847 routes; complete item certification remains at three.

## Current-main reconciliation

Current main `c76cedf4` was independently measured with `--current-main`. Its census matches the historical baseline counts in the table. The candidate route snapshot SHA256 is `fb012c135804f1ba82df37c6279bf2b7632b29b204a46afd31687037357f574c`. Updated official data changed 72 slots across ten enemy mod tables. A scoped comparison preserves the older annotated snapshot and applies the newer official rows.

## Official mod quantities and quest boss sources

Exact unique mod identities are matched to published source, chance, and trigger or mission rotation before assigning one mod card. The generated quantity ledger links 4,185 routes to 4,132 item and source reviews. The Orokin Cell reconciliation removes the aggregate Hyena view and distinguishes the retired Jordas Verdict from the current quest assassination. Remaining fields and full item certification are open.

## Relic refinement coverage

The candidate adds 5,010 paths for 2,505 refined outputs. Each path consumes one exact lower-quality relic and the documented difference in Void Traces. The family index reconstructs the same inputs and costs for the shared planner. Pinned definitions establish the Lith G12 alternate paths' matching market identity and reward table. Vanguard and unrefinable Eterna records are excluded from this refinement action.

## Published item quantity review

The official blueprint/item and mission tables support one named blueprint or component for 465 exact matching slots. Explicit bundle quantities, ambiguous identities and reviewed items are excluded. The ledger retains route fingerprints and the official snapshot hash.

## Vaulted relic locations and landing craft drops

The explicit vault markers in the pinned [Wiki relic data](https://wiki.warframe.com/w/Module:Void/data) identify 17 relics whose 1,692 legacy location projections have no matching current official mission reward. The crosswalk retains their original fingerprints and evidence. These projections are excluded from current acquisition recommendations. Owned relic opening and vendor routes remain intact. A missing official row alone never establishes vault status. [Prime Resurgence FAQ](https://support.warframe.com/hc/en-us/articles/4413725645453-Prime-Resurgence-FAQ) explains the separate rotating purchase route.

Thirty-three exact landing craft blueprint drops now carry the official chance and trigger, quantity, and source-specific requirements. The sources are [Xiphos](https://wiki.warframe.com/w/Xiphos), [Scimitar](https://wiki.warframe.com/w/Scimitar), [Mantis](https://wiki.warframe.com/w/Mantis), and [Parallax](https://www.warframe.com/en/patch-notes/pc/31-6-0). The Hunhow entry remains unverified because the Scimitar acquisition documentation does not establish a playable encounter. Earlier scoped reviews and their original route facts are preserved in the migration ledger.

## Faction Warframe augment offers

The pinned [syndicate offerings](https://github.com/WFCD/warframe-drop-data/blob/470842072676eb07f817a6b46091252268b03a2a/data/syndicates.json) and [mod identities](https://github.com/WFCD/warframe-items/blob/ff575d8d148644a32cb89847d5fa68c0d03b7464/data/json/Mods.json) resolve 390 rank-5 offers for 195 mods. The [Warframe Augment Mods](https://wiki.warframe.com/w/Warframe_Augment_Mods) page establishes the purchase rules. The [Spellbound Harvest](https://wiki.warframe.com/w/Spellbound_Harvest) page resolves one conflicting New Loka rank title. Scoped reviews leave other acquisition methods open.

## Rank-four faction offers

The [Weapon Augment Mods](https://wiki.warframe.com/w/Augment_(Weapon)) rules establish rank 4 and 25,000 Standing for the 24 matching offers in the pinned syndicate snapshot. Each route retains its exact mod identity and source evidence. These scoped reviews do not certify all acquisition methods for the item.

## Rank-three restore blueprints

The [Syndicate rank rules](https://wiki.warframe.com/w/Syndicate) and individual [Ammo](https://wiki.warframe.com/w/Squad_Ammo_Restore), [Energy](https://wiki.warframe.com/w/Squad_Energy_Restore), [Health](https://wiki.warframe.com/w/Squad_Health_Restore) and [Shield](https://wiki.warframe.com/w/Squad_Shield_Restore) pages support the six offers. The exact exported recipe identities establish reusable ten-unit crafting yields. The vendor quantity remains one blueprint.

## Faction Sigil offers

The pinned WFCD offering and item records agree for 60 rank-one through rank-five purchases. [The Wiki vendor module](https://wiki.warframe.com/w/Module:Vendors/data) lists initial Sigils at rank zero, whereas the pinned drop feed places them at rank one. [Warframe Support](https://support.warframe.com/hc/en-us/articles/38802406697229-Syndicates) describes the initial Sigil granted on joining. The six initial Sigils remain unreviewed.

## Faction syandanas and emotes

The [Syandana](https://wiki.warframe.com/w/Syandana) and [Emote](https://wiki.warframe.com/w/Emote) pages establish rank-five purchases at 100,000 and 70,000 Standing respectively. Twenty-eight exact offers match the pinned identities and vendor drops. Captura scenes and stencils remain separate because their additional requirements or prices need investigation.

## Initial faction Sigils

The [Wiki vendor module](https://wiki.warframe.com/w/Module:Vendors/data) specifies rank-zero initial Sigil purchases for 1,000 Standing. The pinned drop feed and faction offering pages label these rank one. [Warframe Support](https://support.warframe.com/hc/en-us/articles/38802406697229-Syndicates) confirms the separate initial grant. The six faction rank tables document the initial resource sacrifices and 10,000 Credits. The module and grant evidence resolve the access distinction.

## Faction Specters

The [Specter page](https://wiki.warframe.com/w/Specter) documents five-unit bundles for 2,500 Standing at the first rank. The [Syndicate death squad rules](https://wiki.warframe.com/w/Syndicate) map each faction to its Eximus blueprint drop and require negative standing. The reviewed sources do not publish the per-Eximus drop or encounter chance. The pinned recipe export establishes one crafted unit per blueprint.

## Syndicate Relic Pack Aya

[Warframe Support](https://support.warframe.com/hc/en-us/articles/4413725645453-Prime-Resurgence-FAQ) confirms Aya can appear in Syndicate Relic Packs. The [Syndicate page](https://wiki.warframe.com/w/Syndicate) documents the 20,000 Standing price, rank two and three relic slots. Exact Aya odds, quantities and individual relic pool membership remain unestablished in the reviewed sources.

## Arcane reward projections

The official-table Arcane crosswalk links 191 removed legacy projections to their verified canonical routes. Six further exact named reward slots record one Arcane. The crosswalk excludes protected item reviews, ambiguous identities, conflicting evidence, differing contexts and routes with recorded costs or inputs. Item-wide completeness remains open.

## Frontier regional resource rolls

Nine Frontier variants have Earth location evidence on their individual Wiki pages. The official enemy table reports a 7% Region Resource roll. The Earth pool supplies the conditional selection and quantity for Ferrite, Rubedo, Neurodes and Detonite Ampules. The 36 routes remain conditional on the enemy spawning. Mission-specific access remains under review.

## Plains regional resource rolls

The [Plains of Eidolon mission](https://wiki.warframe.com/w/Plains_of_Eidolon) lists the Earth resource pool. Thirteen individually documented Tusk variants have a 7% official Region Resource roll. The two identical Tusk Hellion rows describe one published roll and are not added together. The 52 conditional routes retain the Plains location. Individual spawn conditions remain under review.

## Grandmother rotating decorations

Twelve exact decoration identities are linked to Grandmother. The published daily prices range from 5 to 20 Entrati Tokens and may use two token types. The exact daily price remains variable. The source is [Entrati](https://wiki.warframe.com/w/Entrati) and the [vendor listing](https://wiki.warframe.com/w/Module:Vendors/data). These scoped offers do not establish item-wide completeness.

## Vendor identity crosswalk

The Nightwave offers resolve to the Equinox Clisthert and Wukong Macak blueprint identities. The Nightcap offers resolve to the Vapor Specter blueprint and the inventory Kuva resource. Exported recipe results distinguish the named blueprints. The current Wiki lists Vapor Specter at rank 2, while [Update 40](https://www.warframe.com/en/patch-notes/pc/40-0-0) listed rank 1. The route records the disagreement and the lower bound. [Update 44.1](https://www.warframe.com/en/patch-notes/pc/44-1-0) establishes 14,000 Kuva for 75 Fergolyte, three times per week.

## Netracell Lanthorn

The official coffer row and [Update 35](https://www.warframe.com/en/patch-notes/pc/35-0-0) establish a guaranteed Lanthorn. The [Lanthorn page](https://wiki.warframe.com/w/Entrati_Lanthorn) reports that it also drops after the weekly main reward cap. The route identifies the single resource and retains this exception as reported. The broader weekly reward restriction remains distinct.

## Void Surplus checkpoint

The candidate now contains 52,056 routes and 24,550 identities. Ten scoped Void Surplus item reviews cover the six corrected existing items, three newly mapped items and the separate Signa. The five 24-hour booster source identities remain blocked. The 15,000 Endo outcome is a currency reward. Six duplicate blueprint projections are documented in `orokin-blueprint-projection-crosswalk.v1.auto.json.gz`. The source queue has 967 records, including 13 blocked, 705 pending, 237 in progress and 12 verified. Exact duplicate groups remain zero. The 4 certified acquisition items and 919 verified non-item dispositions are unchanged.

## Profit-Taker Phase 3 checkpoint

The candidate contains 52,047 routes, 24,550 identities and 1,876 recipes. The ledger has 10,305 scoped reviews covering 13,206 routes. The source queue has 957 records, including 695 pending, 237 in progress, 13 blocked and 12 verified. Ten official first and repeat completion rows resolve to the Phase 3 source. Nine legacy projections were removed, including two unsupported intact-relic projections. The crosswalk retains their IDs, fingerprints and evidence. The candidate still has 19,188 pending items and three blocked items.

## Profit-Taker Phases 1, 2 and 4

The candidate has 51,995 routes, 24,550 identities and 1,876 recipes. The ledger has 10,331 scoped reviews covering 13,232 routes. The item queue has 19,186 pending, 4,438 in progress, four certified and three blocked identities, alongside 919 verified non-item dispositions. The source queue remains at 957 records. The 52 projection removals are recorded separately from the 26 canonical reward slots.

## Galleon of Ghouls and Ghoul drop reconciliation

The [official event schedule](https://www.warframe.com/en/news/galleon-of-ghouls) and [staff announcement](https://forums.warframe.com/topic/1452987-may-weekend-alerts-galleon-of-ghouls/) distinguish the three May 2025 weekend pools and first-completion inbox rewards. The event has ended. The published drop tables retain 10 repeat slots across the three weekends.

[Update 38.6](https://www.warframe.com/en/patch-notes/pc/38-6-0) added blueprint and component drops from Ghouls. The published enemy tables identify Tak & Lug for Auger and Devourer, and Tonkkatt for Expired and Rictus. Each has a 5% outer roll. The [Tonkkatt](https://wiki.warframe.com/w/Tonkkatt) and [Tak & Lug](https://wiki.warframe.com/w/Tak_%26_Lug) pages identify Olympus and Ghoul Purge locations. The earlier forum mapping differs, so the later published tables govern the item mapping.

The candidate now contains 52,002 routes and 10,339 scoped reviews covering 13,245 routes. The source queue has 931 records, with 669 pending, 237 in progress, 13 blocked and 12 verified. Four acquisition items are certified, 919 non-item dispositions are verified, 4,440 identities are in progress, 19,184 pending and three blocked. Scoped reviews do not certify items.

## Orphix Venom

The [official operation announcement](https://www.warframe.com/en/patch-notes/switch/29-6-5) establishes historical access and the Heart of Deimos and The War Within requirements. The [Wiki event page](https://wiki.warframe.com/w/Operation:_Orphix_Venom) identifies the original AABC distribution. The official drop export has five same-name blocks, with three distinct complete distributions in a 1/3/1 multiplicity. The two additional distributions have no difficulty labels in the export. Their exact probabilities and uncertain mode are retained for historical inspection. No future availability is inferred.

The candidate has 52,022 item routes, 24,550 identities and 1,876 recipes. The ledger contains 10,387 scoped reviews covering 13,293 routes. The source queue has 915 records, including 653 pending, 237 in progress, 13 blocked and 12 verified. The item queue has 19,175 pending, 4,449 in progress, four certified acquisition items and three blocked, alongside 919 verified non-item dispositions.


## Icebind independent rolls

The published A and B headings are separate additional reward and guaranteed Kuva rolls for both chest types. The reconciled routes preserve each Kuva quantity and chance, 200 Vosfor, the exact Archgun Riven identity and the completion grants. First completion remains distinct from repeat completion. Four three-day boosters and the Forma Bundle remain blocked until exact importable identities or bundle contents can be verified. The previous duplicate companion Riven projection has an evidence crosswalk.


## Kullervo’s Hold reward distributions

The published source omits difficulty headings. Update 33.5 establishes the Normal and Steel Path quantity ranges, and the official table supplies their 30/40/30 weights. Six routes retain the mode, quantity, access and completion condition.


## Meso D1 slot diagnostics

The common and uncommon Forma Blueprint slots retain their distinct quantities and chances at all four refinements. The official Update 36.1 change supplies quantity evidence. Eight scoped reviews record the slots, and four false conflict diagnostics are removed.

## Sortie reward table

All 17 published rows reconcile to 12 exact item identities, one 4,000 Endo payout and four unresolved identities. The daily completion table totals 100%. The item routes record quantities, eligibility and daily access; the Endo payout is stored separately. Three booster labels and Legendary Core remain blocked until exact importable identities can be established. Seven prior reviews retain their original fingerprints in the migration ledger. [Published drop tables](https://www.warframe.com/droptables) and [Update 35 access changes](https://www.warframe.com/en/patch-notes/pc/35-0-0).

## Abyssal Zone and Scaldra objectives

The published Normal Vainthorn slots award 6, 7 or 8 at 33.3%, 33.4% and 33.3%. Update 34 separately lists Steel Path quantities of 8, 11 and 12 without relative probabilities. The Steel Path routes retain unpublished odds. A Rank 2 pledged Syndicate sells the Beacon for 5,000 Standing, and the host consumes one on completion. Extra Defixios do not increase the reward. The two Scaldra Gas Can drops are mission-local Faceoff objectives. [Update 34](https://www.warframe.com/en/patch-notes/pc/34-0-0), [Update 38](https://www.warframe.com/en/patch-notes/pc/38-0-0), [published drop tables](https://www.warframe.com/droptables).

## Identified mod rewards and Tyana fragments

Exact-source identity mappings resolve six ambiguous published mod slots. The Otak route requires 60 Belric and 60 Rania Crystal Fragments. Each fragment has a normal rotation reward and conditional normal and Steel Path collection routes. The official patch describes alternating collection rewards of five or seven. Scorch retains the event label and unknown current access. Thirteen scoped reviews preserve these facts without certifying the complete items. [Update 32.3](https://www.warframe.com/en/patch-notes/pc/32-3-0), [Update 33](https://www.warframe.com/en/patch-notes/pc/33-0-0), [Otak](https://wiki.warframe.com/w/Otak).

## Requiem Eterna reward evidence

The eight published 9.5% Intact rows conflict with the Update 42 description of an unrefinable eight-way equal pool. Preserve the original rows as source evidence and use 12.5% for each opening. Eight scoped reviews were migrated without certifying complete item acquisition. [Update 42](https://www.warframe.com/en/patch-notes/pc/42-0-0).

## Deepmines Fergolyte rewards

Six collapsed Fergolyte routes are replaced with 30 distinct quantity slots. Normal awards 11 through 15 and Steel Path awards 15 through 19, with published weights of 19%, 20%, 22%, 20% and 19%. The A table is the common reward on each bounty completion, alongside an uncommon and rare reward. Thirty scoped reviews retain the exact source facts. [Update 40](https://www.warframe.com/en/patch-notes/pc/40-0-0) and [published drop tables](https://www.warframe.com/droptables).

## Isleweaver rewards

The published Normal and Steel Path B tables give Scuttler Husk quantities 16–20 and 20–24 with weights of 19.5%, 19.5%, 22%, 19.5% and 19.5%. Update 39 establishes the completion reward and distinguishes it from the Oraxia chest table. The 26 chest routes now identify the final chest and The Hex prerequisite. Thirty-six scoped reviews retain the separate route facts. [Update 39](https://www.warframe.com/en/patch-notes/pc/39-0-0) and [published drop tables](https://www.warframe.com/droptables).


Tau specimen reconciliation: 6 formerly ambiguous source rows now resolve to the named Coleoptera record. The generic base projection has identical name, description and six drops, with a generic icon. The named record has the carrier icon. See tau-specimen-identity.v1.json for the pinned evidence.

## Corpus Ramsled resource reconciliation

The Corpus resource table is preserved and three Bloodfrenzy-only projections are removed with a fingerprinted crosswalk. Four scoped reviews do not certify complete item acquisition.

## Published table conflicts

Twelve conflicting source records remain unresolved. Their route details now explain the competing published values, with the Deimos Juggernaut intended change linked to the official hotfix.

## Rare Orokin Forma source linkage

The two published Forma rows are linked to the existing distinct container and Lua puzzle routes. Three focused Forma tests, the candidate audit and scoped lint pass. The twelve other published conflicts remain in progress.

## Timed booster and Sortie census

The candidate has 24,555 exact identities, 52,101 routes and 1,876 recipes. Its 10,571 scoped reviews cover 13,451 routes. The item ledger contains 4 certified acquisition items, 919 verified non-item dispositions, 4,493 in progress, 19,136 pending and 3 blocked. The source queue has 852 records, with 580 pending, 249 in progress, 9 blocked and 14 verified. Scoped field review does not establish item completeness.

The compressed route snapshot SHA256 is 8a432be8d144a73077ec806af6fc0e335dcce34d0870203026b1a04d361c8058. The uncompressed SHA256 is 7d274c03a33566929e29e0391823b0609d5b034fadddf714256d1f2cdad37711. These are intermediate figures. The zero-gap acceptance gate remains open.

## Blueprint certification update

Three additional items have complete current-source certificates. Seven acquisition items are certified, 919 non-item entities have verified dispositions, 4,490 items are in progress, 19,136 are pending and 3 remain blocked. The route snapshot and source census are unchanged.

## Cipher research update

The new Tenno Lab route raises the candidate to 52,102 routes and 10,572 scoped reviews covering 13,452 routes. Seven acquisition items are certified, 4,491 are in progress, 19,135 are pending and 3 are blocked. The source queue remains at 852. The compressed SHA256 is d9895b2a05055b4f5de5956918177e09403a3db232e79cfa8582b74b2a447c3e and the uncompressed SHA256 is 6c9f0b33f514272919b4f823eebc26ac72aec9a94f304ec8bc17cac512e7e3cd.

## Clan restore batch reconciliation

Twelve Clan Dojo blueprint identities now have separate lab routes for 1x and 10x medium and 100x large outputs. Research costs are distinct from Foundry build costs. Five 10x Market blueprint labels distinguish them from their single-output counterparts. The 100x Cipher replication price is 15,000 Credits. Individual research dependencies remain partially documented. The candidate has 24,555 identities, 52,114 routes, 1,890 recipes and 10,584 scoped reviews covering 13,464 routes.

## Weekly reward and Conclave reconciliation

Nine published booster slots now retain the three-day effect, weekly tier or Infernum context, and published chance. Three Conclave B-slot diagnostics link to existing exact routes. Six Void Storm regional bundles have published chances but lack verified complete compositions. Source work now has 562 pending, 249 in progress, 15 blocked and 14 verified records.


## Market blueprint certifications

Ten exact Market blueprint identities have a single documented purchase route. Output quantity describes the Foundry recipe, while purchase quantity is one reusable blueprint. The certification fingerprints cover the full route sets.


## Grandmother fixed exchanges

Six token ornaments use fixed token exchanges. Eight Requiem glyphs use 15 Grandmother Tokens during their daily rotation. The Heart of Deimos quest unlocks the vendor. The separate daily decorations retain randomized prices. Warplan corroborates individual costs and limits, and the official Update 29 notes establish vendor access.


## Grandmother scenes and Seriglass

Six Deimos Captura scenes cost 50 Grandmother Tokens each. Seriglass costs 10 after Update 41. Each exchange gives one item and requires the Heart of Deimos vendor unlock.


## Grandmother item certifications

Thirteen permanent exchanges now have full-route certifications with exact token costs and vendor access evidence. The eight rotating glyphs retain scoped reviews until current rotation availability is established.

## Current candidate snapshot

The earlier table records an earlier checkpoint. The current generated summary reports 24,555 identities, 52,129 routes and 1,890 recipes. There are 1,882 permanent, 497 conditional and 22,176 unproven structural paths. Thirty items and 919 non-item entities are verified. The remaining item queue contains 19,089 pending, 4,514 in progress and three blocked identities. Six Deimos gathering routes are scoped reviews with unverified yields and selection rates. See scripts/data/acquisition-overhaul/candidate-summary.v1.json for the generated census.

## Fortuna gathering census

The current candidate has 52,136 routes and 1,896 permanent, 497 conditional and 22,162 unproven structural paths. Fourteen scoped vein and container reviews were added. The queue contains 19,082 pending, 4,521 in progress, 949 verified and three blocked identities. Thirty verified acquisition items and 919 verified non-item entities remain distinct.

## Thumper resource table interpretation

The six resource tables have 152 normalized routes. The source's percentages sum to 400%, 600% or 800%, and do not establish independent per-defeat chances. The official [open-world economy announcement](https://forums.warframe.com/topic/1250412-warframe-rebalance-open-world-economies/) describes a tiered multi-resource system. [Update 31.1](https://forums.warframe.com/topic/1299619-update-3110-echoes-of-war/) confirms counterpart tables for Narmer variants. The crosswalk preserves original values and fingerprints. Membership and exact yields remain under review.

## Plains mining

Ten Plains resources have separately identified vein routes after Cetus access. The pinned WFCD descriptions specify vein colors, and [Update 36](https://www.warframe.com/en/patch-notes/pc/36-0-0) identifies the tools for rare gems. Sentirum and Nyth retain partially known tool access. No mining yield or selection probability is inferred.

## Thumper access

The official economy announcement lists resource tiers. Update 24.6 documents Tusk variants, and Updates 31.1 and 31 document Narmer counterpart tables and bounty access. The exact identity crosswalk is restricted to the intersection of the announced tiers and current feed. Per-defeat chances and variant spawn conditions remain unresolved.

## Isolation Vault projection reconciliation

The complete official Isolation and Arcana Vault tables contain 501 rows across 45 source, rotation and stage distributions. Each sums to 100% within published rounding. The pinned and current official snapshots agree on these rows. Category exports repeated 118 final-stage opportunities, including ten pairs differing only by category file. The bounty crosswalk preserves all superseded IDs and fingerprints.

A further 60 relic-location summaries were checked against exact catalog definitions and the published tables. Twenty-four have exact published stage targets. Thirty-six are absent from the corresponding complete source tables. Their original records and evidence remain in `isolation-vault-relic-crosswalk.v1.auto.json.gz`. No global relic availability disposition follows from this source-specific finding. Digital Extremes described the shared tier rotations in [Update 29.6.5](https://www.warframe.com/fr/patch-notes/switch/29-6-5).

## Quest boss regional resources

Seventeen resource opportunities were added for deployed Ambulas and three quest bosses. The official tables supply the outer roll and regional slot. The pinned regional tables supply selection and quantity. The existing verified Cell routes supply encounter gates. Ambulas drops are scoped to Pluto Corpus Outpost deployments and exclude Hades. Digital Extremes documents the deployment location in [How to Earn Trinity](https://www.warframe.com/en/news/como-obtener-a-trinity-en-warframe).

Five source rows remain in progress. Three previously reviewed item fingerprints were migrated with exact added-route lists. Mutalist Alad V access requires a key, whose cost remains unverified. The prior source detail records the host consumption condition.

## Current ledger metrics

The generated progress report in `scripts/data/acquisition-overhaul/progress-metrics.v1.json` provides current counts and definitions. Run `npx tsx scripts/reportAcquisitionProgress.ts --check` to verify it. The original exact-key detector does not establish cross-source semantic completeness. The Perita crosswalk records 40 removed projections with their published target slots.

## Continuation census

At the Oraxia checkpoint the generated progress metrics report 24,555 identities, 1,251 verified dispositions and 23,304 unverified dispositions. Of the verified identities, 330 are acquisition certifications and 921 are non-item dispositions. There are 12,959 identities without a recorded method after excluding verified non-items. The 0 exact-key duplicate groups and 0 unresolved same-context groups do not establish cross-source semantic clearance. There are 3,471 unknown-chance routes, 185 explicitly unpublished chances and one conflicting documented probability lead. Consult progress-metrics.v1.json for the current generated census and acceptance measurements.
