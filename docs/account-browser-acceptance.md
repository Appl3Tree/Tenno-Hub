# Account browser acceptance

## Upstream reconciliation preview · 2026-12-18

The isolated in-app preview retained Operational Supply rank 1 with 1,000 standing after reload. A synthetic encrypted AlecaFrame fixture was selected after setting Hallowed Eruption to an explicit local zero. Keep-local displayed the row as keeping its local value, reported two other planned changes and preserved the zero after confirmation. No personal data or public forwarding was used.

## Release preview verification

The in-app browser successfully selected and imported a synthetic encrypted AlecaFrame fixture. The preview identified one Mote Amp Blueprint, two Hallowed Eruption copies at ranks 0 and 3, and two Arcane Guardian copies at ranks 2 and 4. After confirmation and reload, both Steel Meridian and New Loka showed quantity two for Hallowed Eruption. The blueprint appeared as a blueprint in Inventory, and the mod and Arcane workspaces showed their rank distributions.

A goal for three Hallowed Eruption copies showed two owned. Farming Planner listed one remaining copy under locked and unknown items, with both vendor routes. An earlier preview interruption caused a dynamic-import error after the local server stopped. Restarting the server and reloading restored the planner. No live cloud session was used.

The current-main candidate also rendered the private development preview on `http://127.0.0.1:5192/Tenno-Hub/`. The production preview used `http://127.0.0.1:5191/Tenno-Hub/`. Both were host-local IPv4. The preview processes were stopped after validation. Candidate-specific observations follow; earlier broader rendered checks remain historical.

## Current-main candidate · 2026-12-18

The Codex in-app browser rendered the private production preview at `http://127.0.0.1:5191/Tenno-Hub/`. Desktop and mobile layouts were observed. No browser console errors or warnings were reported in the checked session. No public tunnel or deployment was used.

- A synthetic profile import was confirmed and persisted after reload.
- An imported rank for each Tau affiliation made both syndicate cards visible. The Tau quest remained uncompleted and unrelated spoiler content remained gated.
- The Fornax vendor displayed inventory quantities and unknown rank restrictions without treating them as unlocked.
- A synthetic profile import provided two Hallowed Eruption copies. Steel Meridian and New Loka both immediately showed quantity two. Removing both copies in Mods changed both vendor totals to zero.
- The file chooser stalled during the AlecaFrame import attempt. The local encrypted importer and reconciliation were exercised by automated tests and a synthetic fixture. A live authenticated cloud session was not exercised. The candidate includes a mocked authenticated account-switching test.

The broader original browser checklist below is historical. It covers the supplied response, synthetic AlecaFrame file, Arcane ranks, planners, Progress Pack and additional layouts on the earlier workspace. Those scenarios are not claimed as newly rendered on the current-main candidate.

## Rendered checks · 2026-12-16

The Codex in-app browser rendered a unique static marker on `http://127.0.0.1:5180/`, then the development application at `http://127.0.0.1:5182/Tenno-Hub/` and the production preview at `http://127.0.0.1:5181/Tenno-Hub/`. The earlier timeouts came from running the servers in the sandbox's separate loopback network. Host-local servers bound to IPv4 loopback worked. No public forwarding or deployment was used. The application base path was required. Browser console inspection reported no errors or warnings on the checked startup pages.

The real supplied profile was imported through the rendered preview in an isolated browser profile. A locally generated AlecaFrame fixture exercised the actual encrypted-file importer. The fixture contained two ranked Hallowed Eruption copies and two differently ranked Arcane Guardian copies. No personal identifiers or account files are included in this report.

| Scenario | Rendered observation |
| --- | --- |
| Account import | Preview and confirmation succeeded using the supplied response. |
| AlecaFrame import | Import preview and confirmation succeeded using the synthetic fixture. Reimport after restoration showed no planned changes. |
| Shared ownership | Steel Meridian and New Loka each immediately showed two Hallowed Eruption copies. Removing both in Mods changed both vendors to zero. |
| Standing | The production Syndicates page rendered positive and negative rank coordinates with the raw profile value and the public-export provenance. Daily caps were displayed separately. The non-standing Kahl, Nightcap and Nightwave cards did not display a spendable standing balance. |
| Arcane ranks | The inventory detail showed one rank-2 and one rank-4 Arcane Guardian. |
| Persistence | Reload preserved the removal. Progress Pack download and replacement restored the prior state. |
| Planner | The owned augment could be selected as a goal. Farming Planner showed the missing rank prerequisite rather than claiming immediate access. |
| Other workspaces | Handbook and Star Chart rendered. Tau remained behind its quest spoiler gate. |
| Layout | Desktop Handbook and a mobile Steel Meridian vendor modal were visually inspected. |

The rendered session also inspected local profile settings. Synthetic storage-scope tests cover guest and account switching, persistence and isolation. Authenticated cloud switching was not exercised. The rendered session did not exhaust every profile-switching, manual-override, blueprint, standing and Tau boundary combination. Automated integration and boundary tests cover additional cases. The supplied response has no Tau affiliation balances, so Tau live balances cannot be verified by replay. This is a source limitation and requires no user action.
## PR #475 correctness follow-up

On the local release candidate, the in-app browser imported a synthetic profile, displayed its 100,000 rank-5 standing, and cleared the balance when rank changed to 1. A `-` input remained unknown and an explicit `0` was accepted. A second synthetic profile import supplied an explicit zero. A Progress Pack for another synthetic account was rejected with the account-conflict message. Full identity, quantity and restoration edge cases are covered by automated tests. Live Google Drive and authenticated cloud services were not used.
