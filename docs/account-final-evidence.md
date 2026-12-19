# Account integration source findings

## Vendor identity

The [ownership audit](syndicate-ownership-audit.md) resolves 2,423/2,423 inventory-eligible offerings and 2,423/2,458 overall. It contains 2,188 distinct canonical identities. The [exceptions](syndicate-ownership-exceptions.md) account for 27 bundles, four trade-in services, three permanent unlocks and one wallet reward. These are not single inventory stacks. Repeatable inventory offerings remain eligible.

The Quills' Mote Amp Blueprint has the store path `/Lotus/StoreItems/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint`. The corresponding recipe path is `/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint`, and its exported result is `/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon`. The [public recipe export](../external/warframe-public-export-plus/raw/ExportRecipes.json), [syndicate export](../external/warframe-public-export-plus/raw/ExportSyndicates.json) and [Mote Amp page](https://wiki.warframe.com/w/Mote_Amp) support the mapping. The synthetic AlecaFrame Recipes test distinguishes recipe and output.

## Standing

The [independent profile adapter](https://github.com/calamity-inc/browse.wf/blob/senpai/profile.ts#L362) subtracts the rank maximum for negative ranks and the rank minimum for nonnegative ranks. [ExportSyndicates](https://browse.wf/warframe-public-export-plus/ExportSyndicates.json) supplies the intervals. Rank zero retains the raw coordinate within its adjacent boundaries. Out-of-range values remain unknown.

| Reported example | Calculation | Result |
| --- | --- | ---: |
| Arbiters of Hexis | 278313 − 240000 | 38313 |
| Cephalon Suda | 276204 − 240000 | 36204 |
| Steel Meridian | 293406 − 240000 | 53406 |
| New Loka | −71000 − (−27000) | −44000 |
| Red Veil | −27000 − (−27000) | 0 |

These are calculated coordinates supported by the adapter and exported boundaries. The supplied response contains no Tau affiliations. [Fornax](https://wiki.warframe.com/w/Fornax_Alliance) and [Cleaving Glaive](https://wiki.warframe.com/w/Cleaving_Glaive) independently list rank capacities of 5000, 22000, 44000, 70000, 99000 and 132000. The pipeline derives cumulative boundaries for each system from its own table. Tau conversions use the independently documented coordinate convention and remain labeled as Wiki-derived.

[Simaris](https://wiki.warframe.com/w/Cephalon_Simaris) has no ranks and a 125000 capacity. A rank-zero value within that range is retained directly. [Conclave](https://wiki.warframe.com/w/Conclave) has a rank ladder and exported intervals. Kahl's Garrison and Nightcap use non-standing progression and are excluded from conversion.

Boundary tests cover each registered standing system, transitions, negative ranks, maximum balances, missing values and inconsistent inputs. A coordinate outside its reported interval is not used for affordability. Raw values and source provenance persist.

## Rank gates

The final targeted pass also checked the [official Update 45 notes](https://forums.warframe.com/topic/1534598-update-45-tau/), the [Helamek inventory](https://wiki.warframe.com/w/Helamek), the [Catulast inventory](https://wiki.warframe.com/w/Catulast), and the [vendor Lua data](https://wiki.warframe.com/w/Module:Vendors/data). The official notes establish vendor access through syndicate progression, and the Catulast page establishes a shared weekly 30-Aya purchase limit. None of these sources gives the individual rank locks for the 73 Helamek entries or three Aya exchanges. The checked-in Public Export Plus syndicate data lacks those vendor manifests. The [grouped report](syndicate-rank-gate-groups.md) retains each price and unknown gate. These entries preserve inventory ownership and acquisition sources, while purchase access remains unknown.

The [76 unknown gates](syndicate-rank-gate-groups.md) are grouped by vendor. The public export lacks Tau vendor manifests. The [Helamek](https://wiki.warframe.com/w/Helamek) gallery lists prices without item ranks. [Catulast](https://wiki.warframe.com/w/Catulast) lists the three Aya bundles and their weekly combined limit of 30 Aya. The [vendor module](https://wiki.warframe.com/w/Module%3AVendors/data) and [Update 45 notes](https://www.warframe.com/en/patch-notes/pc/45-0-0) do not establish item-level locks for these entries. A future public manifest can resolve them. Until then, purchase access remains unknown.

The [Business](https://wiki.warframe.com/w/The_Business) and vendor module explicitly list Virmink Pheromone Synthesizer at rank one. This resolves the previous 77th conflict with the export's rank zero.

## Equipment and API fields

The [independent build importer](https://github.com/JAYST3AM/wfm-dashboard/blob/main/docs/player-build-import.md) documents slot polarity names and unique instance joins. The application accepts known polarity names for uniquely matched equipped instances and rejects conflicting or unknown entries. Build Planner application is explicit and changes only main slot polarities. Cosmetic colors, server cache fields and undocumented feature bits remain excluded from progression.

The [functional review](account-api-functional-coverage.md) counts consumers independently from structural containers. Metadata-only fields are retained without inventing mechanics. The [reconciliation rules](account-data-reconciliation.md) describe precedence and persistence.
