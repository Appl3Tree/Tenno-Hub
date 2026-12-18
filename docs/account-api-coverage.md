# Account API field coverage

Observed structural paths, generated from the supplied sanitized audit. This is a sample, not an API contract. No account values are included. Regenerate with `node scripts/generateAccountCoverage.mjs <sanitized-audit.md>` after reviewing the classifications.

Paths: **368**. Implemented **30**, partial **159**, excluded **178**, unresolved **1**. Containers are counted as paths.

Implemented dispositions include **16** scalar paths mapped to consumers and **14** structural paths. Partial paths can also have functional consumers. These counts do not establish individual browser validation.

## Interpretation and consumers

All groups use the supplied structural audit as evidence of shape. Raw profile values are authoritative only for what the response reports. Interpretation is based on the adapter and the references below. Partial groups have unverified semantics or incomplete downstream consumers.

| Group | Disposition | Meaning | Normalization | Persistence | Current UI | Limits / proposed consumer |
|---|---|---|---|---|---|---|
| FocusSelection | Partial | Reported Focus school for the preset | Validate the five AP school identifiers | Account observations with provenance | Account Profile | Does not establish Focus node unlocks or change local choices |
| Alliance | Partial | Reported alliance membership | Validate the opaque alliance ID or explicit null | Account observations with provenance | Account Profile membership indicator | Alliance name and permissions are unavailable |
| Envelope | Implemented | Response envelope | Select Results[0], also accept an unwrapped object | Parser; no separate storage | Profile import | Validate shape |
| Identity | Implemented | Account identity | Unwrap $oid and compare before import | Account observations and player ID | Import guard | Identifier only |
| Affiliations | Partial | Syndicate or seasonal rank and raw standing | Resolve exact tags and retain raw coordinates; spendable standing remains unknown | Observations and syndicate state | Account Profile and Syndicates | Live comparisons and special coordinates need verification |
| Daily | Partial | Reported daily allowance | Retain integers; estimate supported caps only | Account observations | Account Profile and Dashboard | Capture time and raw remaining semantics unverified |
| Missions | Partial | Mission completion and tier | Resolve known tags; retain explicit tiers without applying them | Observations and mission state | Star Chart | Tier semantics and unknown tags need verification |
| Challenges | Partial | Challenge name and progress | Expand short names; preserve progress | Challenge state | Challenges | Unknown IDs and seasonal completion need verification |
| Mastery | Partial | Equipment affinity XP | Resolve masterable catalog paths; exclude rank-40 inference | Mastery state | Mastery and inventory views | XP is not ownership |
| Equipped | Partial | Reported preset equipment and instance references | Join unique preset references to inventory entries; discard instance IDs | Reported equipment metadata only | Account Profile | Mod configurations, cosmetics and other slots remain unverified |
| Pools | Partial | Reported intrinsic point pools | Retain integers without interpreting spendability | Account observations | Account Profile | Earned versus unspent semantics require verification |
| Intrinsics | Partial | Railjack and Duviri intrinsic ranks | Map known LPS keys | Intrinsic state | Intrinsics | Unknown keys excluded |
| Player | Implemented | Player and clan display metadata | Validate numeric fields and sanitize display name | Player state | Profile header and settings | Clan metadata is not clan permissions |
| Metadata | Partial | Account creation date and reported unlock or alignment metadata | Decode Extended JSON dates; retain typed values | Account observations | Account Profile creation date | Unlock and alignment values do not establish quest completion |
| Statistics | Partial | Activity counters by entity | Keep finite numeric values and type as reported; resolve exact public names where available | Account statistics | Account Profile | Identity resolution remains incomplete; scan counts do not establish Codex completion |
| Totals | Partial | Account activity counters | Keep finite numeric values | Account statistics | Account Profile | Some counters are masks or use undocumented units |
| Races | Implemented | Race high scores | Retain each named score | Account statistics | Account Profile | Dynamic race keys |
| Loadout | Excluded | Equipped items, appearance and configuration | No ownership inference from loadout or instance IDs | Not stored | Future loadout viewer | Requires instance-aware adapter |
| Internal | Excluded | Creation, cache and server metadata | No account progression inference | Not stored | Diagnostics if needed | Extended JSON dates require explicit decoding |
| Unresolved | Unresolved | Alignment or title metadata | No conversion without verified semantics | Not stored | Future profile display | Meaning and consumer require verification |
| Excluded | Excluded | Platform, social, cosmetic or internal metadata | No reliable progression consumer established | Not stored | Review when a verified consumer exists | Semantics or privacy scope unverified |

Evidence includes [Warframe Update 45](https://www.warframe.com/en/patch-notes/pc/45-0-0), [Standing](https://wiki.warframe.com/w/Standing), [Focus](https://wiki.warframe.com/w/Focus), and the [independent profile adapter](https://github.com/calamity-inc/browse.wf/blob/senpai/profile.ts). These sources do not establish every raw field's semantics. The supplied audit establishes field presence and types only.

## Observed paths

Each row inherits the meaning, parser, persistence, UI, normalization, authority and evidence of its group above. The final path segment identifies the specific field.

| Source path | Type | Group | Disposition |
|---|---|---|---|
| `$` | dict | Envelope | Implemented |
| `$.Results` | list | Envelope | Implemented |
| `$.Results[]` | dict | Envelope | Implemented |
| `$.Results[].AccountId` | dict | Identity | Implemented |
| `$.Results[].AccountId.$oid` | str | Identity | Implemented |
| `$.Results[].Affiliations` | list | Affiliations | Partial |
| `$.Results[].Affiliations[]` | dict | Affiliations | Partial |
| `$.Results[].Affiliations[].Standing` | int | Affiliations | Partial |
| `$.Results[].Affiliations[].Tag` | str | Affiliations | Partial |
| `$.Results[].Affiliations[].Title` | int | Affiliations | Partial |
| `$.Results[].Alignment` | dict | Metadata | Partial |
| `$.Results[].Alignment.Alignment` | float | Metadata | Partial |
| `$.Results[].Alignment.Wisdom` | int | Metadata | Partial |
| `$.Results[].AllianceId` | dict | Alliance | Partial |
| `$.Results[].AllianceId.$oid` | str | Alliance | Partial |
| `$.Results[].ChallengeProgress` | list | Challenges | Partial |
| `$.Results[].ChallengeProgress[]` | dict | Challenges | Partial |
| `$.Results[].ChallengeProgress[].Name` | str | Challenges | Partial |
| `$.Results[].ChallengeProgress[].Progress` | int | Challenges | Partial |
| `$.Results[].Created` | dict | Metadata | Partial |
| `$.Results[].Created.$date` | dict | Metadata | Partial |
| `$.Results[].Created.$date.$numberLong` | str | Metadata | Partial |
| `$.Results[].DailyAffiliation` | int | Daily | Partial |
| `$.Results[].DailyAffiliationCavia` | int | Daily | Partial |
| `$.Results[].DailyAffiliationCetus` | int | Daily | Partial |
| `$.Results[].DailyAffiliationEntrati` | int | Daily | Partial |
| `$.Results[].DailyAffiliationGlaive` | int | Daily | Partial |
| `$.Results[].DailyAffiliationHex` | int | Daily | Partial |
| `$.Results[].DailyAffiliationKahl` | int | Daily | Partial |
| `$.Results[].DailyAffiliationLibrary` | int | Daily | Partial |
| `$.Results[].DailyAffiliationNecraloid` | int | Daily | Partial |
| `$.Results[].DailyAffiliationPvp` | int | Daily | Partial |
| `$.Results[].DailyAffiliationQuills` | int | Daily | Partial |
| `$.Results[].DailyAffiliationSolaris` | int | Daily | Partial |
| `$.Results[].DailyAffiliationTaufornax` | int | Daily | Partial |
| `$.Results[].DailyAffiliationVentkids` | int | Daily | Partial |
| `$.Results[].DailyAffiliationVox` | int | Daily | Partial |
| `$.Results[].DailyAffiliationZariman` | int | Daily | Partial |
| `$.Results[].DailyFocus` | int | Daily | Partial |
| `$.Results[].DeathMarks` | list | Excluded | Excluded |
| `$.Results[].DeathMarks[]` | str | Excluded | Excluded |
| `$.Results[].DeathSquadable` | bool | Excluded | Excluded |
| `$.Results[].DisplayName` | str | Player | Implemented |
| `$.Results[].GuildClass` | int | Player | Implemented |
| `$.Results[].GuildEmblem` | bool | Excluded | Excluded |
| `$.Results[].GuildId` | dict | Excluded | Excluded |
| `$.Results[].GuildId.$oid` | str | Excluded | Excluded |
| `$.Results[].GuildName` | str | Player | Implemented |
| `$.Results[].GuildTier` | int | Player | Implemented |
| `$.Results[].GuildXp` | int | Player | Implemented |
| `$.Results[].Harvestable` | bool | Excluded | Excluded |
| `$.Results[].LoadOutInventory` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[]` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[]` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].Skins` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].Skins[]` | str | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].attcol` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].attcol.e1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].attcol.en` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].attcol.m0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].attcol.m1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].attcol.t0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].attcol.t1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].attcol.t2` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].attcol.t3` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].pricol` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].pricol.e1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].pricol.en` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].pricol.m0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].pricol.m1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].pricol.t0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].pricol.t1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].pricol.t2` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Configs[].pricol.t3` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Features` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].FocusLens` | str | Equipped | Partial |
| `$.Results[].LoadOutInventory.LongGuns[].ItemId` | dict | Equipped | Partial |
| `$.Results[].LoadOutInventory.LongGuns[].ItemId.$oid` | str | Equipped | Partial |
| `$.Results[].LoadOutInventory.LongGuns[].ItemType` | str | Mastery | Partial |
| `$.Results[].LoadOutInventory.LongGuns[].Polarity` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Polarity[]` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Polarity[].Slot` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Polarity[].Value` | str | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].Polarized` | int | Equipped | Partial |
| `$.Results[].LoadOutInventory.LongGuns[].UpgradeVer` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.LongGuns[].XP` | int | Mastery | Partial |
| `$.Results[].LoadOutInventory.Melee` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[]` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[]` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[].Skins` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[].Skins[]` | str | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[].pricol` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[].pricol.en` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[].pricol.m0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[].pricol.m1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[].pricol.t0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[].pricol.t1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[].pricol.t2` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].Configs[].pricol.t3` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].ItemId` | dict | Equipped | Partial |
| `$.Results[].LoadOutInventory.Melee[].ItemId.$oid` | str | Equipped | Partial |
| `$.Results[].LoadOutInventory.Melee[].ItemType` | str | Mastery | Partial |
| `$.Results[].LoadOutInventory.Melee[].UpgradeVer` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Melee[].XP` | int | Mastery | Partial |
| `$.Results[].LoadOutInventory.Pistols` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[]` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[]` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[].Skins` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[].Skins[]` | str | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[].pricol` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[].pricol.en` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[].pricol.m0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[].pricol.m1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[].pricol.t0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[].pricol.t1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[].pricol.t2` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Configs[].pricol.t3` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].Features` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].FocusLens` | str | Equipped | Partial |
| `$.Results[].LoadOutInventory.Pistols[].ItemId` | dict | Equipped | Partial |
| `$.Results[].LoadOutInventory.Pistols[].ItemId.$oid` | str | Equipped | Partial |
| `$.Results[].LoadOutInventory.Pistols[].ItemType` | str | Mastery | Partial |
| `$.Results[].LoadOutInventory.Pistols[].UpgradeVer` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Pistols[].XP` | int | Mastery | Partial |
| `$.Results[].LoadOutInventory.Suits` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[]` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[]` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].Skins` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].Skins[]` | str | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].attcol` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].attcol.en` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].attcol.m0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].attcol.m1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].attcol.t0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].attcol.t1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].attcol.t2` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].attcol.t3` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].pricol` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].pricol.en` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].pricol.m0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].pricol.t0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].pricol.t1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].pricol.t2` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].pricol.t3` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].syancol` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].syancol.en` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].syancol.m0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].syancol.m1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].syancol.t0` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].syancol.t1` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].syancol.t2` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Configs[].syancol.t3` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].Features` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].InfestationDate` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].InfestationDate.$date` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].InfestationDate.$date.$numberLong` | str | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].ItemId` | dict | Equipped | Partial |
| `$.Results[].LoadOutInventory.Suits[].ItemId.$oid` | str | Equipped | Partial |
| `$.Results[].LoadOutInventory.Suits[].ItemType` | str | Mastery | Partial |
| `$.Results[].LoadOutInventory.Suits[].UpgradeVer` | int | Loadout | Excluded |
| `$.Results[].LoadOutInventory.Suits[].XP` | int | Mastery | Partial |
| `$.Results[].LoadOutInventory.WeaponSkins` | list | Loadout | Excluded |
| `$.Results[].LoadOutInventory.WeaponSkins[]` | dict | Loadout | Excluded |
| `$.Results[].LoadOutInventory.WeaponSkins[].ItemType` | str | Mastery | Partial |
| `$.Results[].LoadOutInventory.XPInfo` | list | Mastery | Partial |
| `$.Results[].LoadOutInventory.XPInfo[]` | dict | Mastery | Partial |
| `$.Results[].LoadOutInventory.XPInfo[].ItemType` | str | Mastery | Partial |
| `$.Results[].LoadOutInventory.XPInfo[].XP` | int | Mastery | Partial |
| `$.Results[].LoadOutPreset` | dict | Equipped | Partial |
| `$.Results[].LoadOutPreset.Favorite` | bool | Excluded | Excluded |
| `$.Results[].LoadOutPreset.FocusSchool` | str | FocusSelection | Partial |
| `$.Results[].LoadOutPreset.PresetIcon` | str | Excluded | Excluded |
| `$.Results[].LoadOutPreset.h` | dict | Excluded | Excluded |
| `$.Results[].LoadOutPreset.h.ItemId` | dict | Excluded | Excluded |
| `$.Results[].LoadOutPreset.h.ItemId.$oid` | str | Excluded | Excluded |
| `$.Results[].LoadOutPreset.h.cus` | int | Excluded | Excluded |
| `$.Results[].LoadOutPreset.h.mod` | int | Excluded | Excluded |
| `$.Results[].LoadOutPreset.l` | dict | Equipped | Partial |
| `$.Results[].LoadOutPreset.l.ItemId` | dict | Equipped | Partial |
| `$.Results[].LoadOutPreset.l.ItemId.$oid` | str | Equipped | Partial |
| `$.Results[].LoadOutPreset.l.cus` | int | Excluded | Excluded |
| `$.Results[].LoadOutPreset.l.hide` | bool | Excluded | Excluded |
| `$.Results[].LoadOutPreset.l.mod` | int | Equipped | Partial |
| `$.Results[].LoadOutPreset.m` | dict | Equipped | Partial |
| `$.Results[].LoadOutPreset.m.ItemId` | dict | Equipped | Partial |
| `$.Results[].LoadOutPreset.m.ItemId.$oid` | str | Equipped | Partial |
| `$.Results[].LoadOutPreset.m.cus` | int | Excluded | Excluded |
| `$.Results[].LoadOutPreset.m.hide` | bool | Excluded | Excluded |
| `$.Results[].LoadOutPreset.m.mod` | int | Equipped | Partial |
| `$.Results[].LoadOutPreset.n` | str | Excluded | Excluded |
| `$.Results[].LoadOutPreset.p` | dict | Equipped | Partial |
| `$.Results[].LoadOutPreset.p.ItemId` | dict | Equipped | Partial |
| `$.Results[].LoadOutPreset.p.ItemId.$oid` | str | Equipped | Partial |
| `$.Results[].LoadOutPreset.p.cus` | int | Excluded | Excluded |
| `$.Results[].LoadOutPreset.p.mod` | int | Equipped | Partial |
| `$.Results[].LoadOutPreset.s` | dict | Equipped | Partial |
| `$.Results[].LoadOutPreset.s.ItemId` | dict | Equipped | Partial |
| `$.Results[].LoadOutPreset.s.ItemId.$oid` | str | Equipped | Partial |
| `$.Results[].LoadOutPreset.s.cus` | int | Excluded | Excluded |
| `$.Results[].LoadOutPreset.s.mod` | int | Equipped | Partial |
| `$.Results[].MigratedToConsole` | bool | Excluded | Excluded |
| `$.Results[].Missions` | list | Missions | Partial |
| `$.Results[].Missions[]` | dict | Missions | Partial |
| `$.Results[].Missions[].Completes` | int | Missions | Partial |
| `$.Results[].Missions[].Tag` | str | Missions | Partial |
| `$.Results[].Missions[].Tier` | int | Missions | Partial |
| `$.Results[].OperatorLoadOuts` | list | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[]` | dict | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].Skins` | list | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].Skins[]` | str | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].attcol` | dict | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].attcol.e1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].attcol.en` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].attcol.m0` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].attcol.m1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].attcol.t0` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].attcol.t1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].attcol.t2` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].attcol.t3` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].cloth` | dict | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].cloth.e1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].cloth.en` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].cloth.m0` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].cloth.m1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].cloth.t0` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].cloth.t1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].cloth.t2` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].cloth.t3` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].eyecol` | dict | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].eyecol.e1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].eyecol.en` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].eyecol.m0` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].eyecol.m1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].eyecol.t0` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].eyecol.t1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].eyecol.t2` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].eyecol.t3` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].facial` | dict | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].facial.e1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].facial.en` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].facial.t0` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].facial.t1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].facial.t2` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].facial.t3` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].pricol` | dict | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].pricol.e1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].pricol.en` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].pricol.m0` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].pricol.m1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].pricol.t0` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].pricol.t1` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].pricol.t2` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].pricol.t3` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].sigcol` | dict | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].sigcol.en` | int | Excluded | Excluded |
| `$.Results[].OperatorLoadOuts[].sigcol.t1` | int | Excluded | Excluded |
| `$.Results[].PlatformNames` | list | Excluded | Excluded |
| `$.Results[].PlatformNames[]` | str | Excluded | Excluded |
| `$.Results[].PlayerLevel` | int | Player | Implemented |
| `$.Results[].PlayerSkills` | dict | Intrinsics | Partial |
| `$.Results[].PlayerSkills.LPP_DRIFTER` | int | Pools | Partial |
| `$.Results[].PlayerSkills.LPP_SPACE` | int | Pools | Partial |
| `$.Results[].PlayerSkills.LPS_COMMAND` | int | Intrinsics | Partial |
| `$.Results[].PlayerSkills.LPS_DRIFT_COMBAT` | int | Intrinsics | Partial |
| `$.Results[].PlayerSkills.LPS_DRIFT_ENDURANCE` | int | Intrinsics | Partial |
| `$.Results[].PlayerSkills.LPS_DRIFT_OPPORTUNITY` | int | Intrinsics | Partial |
| `$.Results[].PlayerSkills.LPS_DRIFT_RIDING` | int | Intrinsics | Partial |
| `$.Results[].PlayerSkills.LPS_ENGINEERING` | int | Intrinsics | Partial |
| `$.Results[].PlayerSkills.LPS_GUNNERY` | int | Intrinsics | Partial |
| `$.Results[].PlayerSkills.LPS_PILOTING` | int | Intrinsics | Partial |
| `$.Results[].PlayerSkills.LPS_TACTICAL` | int | Intrinsics | Partial |
| `$.Results[].TitleType` | str | Unresolved | Unresolved |
| `$.Results[].UnlockedAlignment` | bool | Metadata | Partial |
| `$.Results[].UnlockedOperator` | bool | Metadata | Partial |
| `$.Stats` | dict | Statistics | Partial |
| `$.Stats.Abilities` | list | Statistics | Partial |
| `$.Stats.Abilities[]` | dict | Statistics | Partial |
| `$.Stats.Abilities[].type` | str | Statistics | Partial |
| `$.Stats.Abilities[].used` | int | Statistics | Partial |
| `$.Stats.CipherTime` | float | Totals | Partial |
| `$.Stats.CiphersFailed` | int | Totals | Partial |
| `$.Stats.CiphersSolved` | int | Totals | Partial |
| `$.Stats.Deaths` | int | Totals | Partial |
| `$.Stats.DestroyCount` | int | Totals | Partial |
| `$.Stats.Enemies` | list | Statistics | Partial |
| `$.Stats.Enemies[]` | dict | Statistics | Partial |
| `$.Stats.Enemies[].assists` | int | Statistics | Partial |
| `$.Stats.Enemies[].captures` | int | Statistics | Partial |
| `$.Stats.Enemies[].deaths` | int | Statistics | Partial |
| `$.Stats.Enemies[].executions` | int | Statistics | Partial |
| `$.Stats.Enemies[].headshots` | int | Statistics | Partial |
| `$.Stats.Enemies[].kills` | int | Statistics | Partial |
| `$.Stats.Enemies[].type` | str | Statistics | Partial |
| `$.Stats.FishCount` | int | Totals | Partial |
| `$.Stats.FomorianEventScore` | int | Totals | Partial |
| `$.Stats.GuildName` | str | Excluded | Excluded |
| `$.Stats.HealCount` | int | Totals | Partial |
| `$.Stats.Income` | int | Totals | Partial |
| `$.Stats.InvasionEventCorpusScore` | int | Totals | Partial |
| `$.Stats.InvasionEventGrineerScore` | int | Totals | Partial |
| `$.Stats.MeleeKills` | int | Totals | Partial |
| `$.Stats.Missions` | list | Statistics | Partial |
| `$.Stats.MissionsCompleted` | int | Totals | Partial |
| `$.Stats.MissionsDumped` | int | Totals | Partial |
| `$.Stats.MissionsFailed` | int | Totals | Partial |
| `$.Stats.MissionsInterrupted` | int | Totals | Partial |
| `$.Stats.MissionsQuit` | int | Totals | Partial |
| `$.Stats.Missions[]` | dict | Statistics | Partial |
| `$.Stats.Missions[].highScore` | int | Statistics | Partial |
| `$.Stats.Missions[].type` | str | Statistics | Partial |
| `$.Stats.OlliesCrashCourseScore` | int | Totals | Partial |
| `$.Stats.PVP` | list | Statistics | Partial |
| `$.Stats.PVP[]` | dict | Statistics | Partial |
| `$.Stats.PVP[].suitDeaths` | int | Statistics | Partial |
| `$.Stats.PVP[].suitKills` | int | Statistics | Partial |
| `$.Stats.PVP[].type` | str | Statistics | Partial |
| `$.Stats.PVP[].weaponKills` | int | Statistics | Partial |
| `$.Stats.PickupCount` | int | Totals | Partial |
| `$.Stats.PlayerLevel` | int | Totals | Partial |
| `$.Stats.PvpGamesPendingMask` | int | Totals | Partial |
| `$.Stats.PvpPveGamesPendingMask` | int | Totals | Partial |
| `$.Stats.Races` | dict | Races | Implemented |
| `$.Stats.Races.VenusRace11` | dict | Races | Implemented |
| `$.Stats.Races.VenusRace11.highScore` | int | Races | Implemented |
| `$.Stats.Races.VenusRace12` | dict | Races | Implemented |
| `$.Stats.Races.VenusRace12.highScore` | int | Races | Implemented |
| `$.Stats.Races.VenusRace13` | dict | Races | Implemented |
| `$.Stats.Races.VenusRace13.highScore` | int | Races | Implemented |
| `$.Stats.Races.VenusRace17` | dict | Races | Implemented |
| `$.Stats.Races.VenusRace17.highScore` | int | Races | Implemented |
| `$.Stats.Races.VenusRace19` | dict | Races | Implemented |
| `$.Stats.Races.VenusRace19.highScore` | int | Races | Implemented |
| `$.Stats.Races.VenusRace2` | dict | Races | Implemented |
| `$.Stats.Races.VenusRace2.highScore` | int | Races | Implemented |
| `$.Stats.Races.VenusRace21` | dict | Races | Implemented |
| `$.Stats.Races.VenusRace21.highScore` | int | Races | Implemented |
| `$.Stats.Races.VenusRace4` | dict | Races | Implemented |
| `$.Stats.Races.VenusRace4.highScore` | int | Races | Implemented |
| `$.Stats.Races.VenusRace6` | dict | Races | Implemented |
| `$.Stats.Races.VenusRace6.highScore` | int | Races | Implemented |
| `$.Stats.Rank` | int | Totals | Partial |
| `$.Stats.Rating` | int | Totals | Partial |
| `$.Stats.ReviveCount` | int | Totals | Partial |
| `$.Stats.Scans` | list | Statistics | Partial |
| `$.Stats.Scans[]` | dict | Statistics | Partial |
| `$.Stats.Scans[].scans` | int | Statistics | Partial |
| `$.Stats.Scans[].type` | str | Statistics | Partial |
| `$.Stats.TimePlayedSec` | float | Totals | Partial |
| `$.Stats.Weapons` | list | Statistics | Partial |
| `$.Stats.Weapons[]` | dict | Statistics | Partial |
| `$.Stats.Weapons[].assists` | int | Statistics | Partial |
| `$.Stats.Weapons[].equipTime` | float | Statistics | Partial |
| `$.Stats.Weapons[].fired` | int | Statistics | Partial |
| `$.Stats.Weapons[].headshots` | int | Statistics | Partial |
| `$.Stats.Weapons[].hits` | int | Statistics | Partial |
| `$.Stats.Weapons[].kills` | int | Statistics | Partial |
| `$.Stats.Weapons[].type` | str | Statistics | Partial |
| `$.Stats.Weapons[].xp` | int | Statistics | Partial |
| `$.TechProjects` | list | Internal | Excluded |
| `$.XpCacheExpiryDate` | dict | Internal | Excluded |
| `$.XpCacheExpiryDate.$date` | dict | Internal | Excluded |
| `$.XpCacheExpiryDate.$date.$numberLong` | str | Internal | Excluded |
| `$.XpComponents` | list | Internal | Excluded |
