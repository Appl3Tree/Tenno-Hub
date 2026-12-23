# Tenno-Hub | Include and exclude Codex results without losing unrelated items

Implement, test and release this change in [Appl3Tree/Tenno-Hub](https://github.com/Appl3Tree/Tenno-Hub). Work as a senior frontend and search engineer, an accessibility-minded product designer, a QA lead and a veteran Warframe player. Start from the current integrated app. Treat the existing Codex, artwork, acquisition details, planners and account integration as capabilities to preserve.

## 1. The outcome I want

I open the Codex to catch up on an update. I choose Update 42. I want to hide Blueprints, hide Vaulted Primes and remove equipment I have already mastered. I should still see the matching Mods, Arcanes, components, resources, available Primes and ordinary equipment. If I decide I do not want Mods either, I should be able to exclude Mods without rebuilding that search.

Make these four actions obvious on a phone and a desktop.

1. **Show everything except Blueprints.** I can do it from the existing category row without selecting every other type, opening a menu or knowing a shortcut.
2. **Hide only Vaulted Primes.** Everything outside that specific group remains eligible. I can still isolate each of the existing Prime groups.
3. **Hide everything I have mastered.** Selecting **Not mastered** must keep items that have no mastery system. I can narrow this to mastery-eligible equipment when that is my actual goal.
4. **Take back any one decision.** I can tell what is hidden and undo it in one action without losing my patch, search, other filters or position in the filter row.

Treat the combined journey as the primary acceptance test. A patch may have few eligible items. Prove the behavior with real catalog data and controlled examples where every distinction is observable.

## 2. Inspect the implementation and choose the interaction deliberately

Read the repository instructions and current status, check the working tree, identify the actual base commit and reproduce the behavior with a clean test profile. Record a short plan, design decision, failure cases and expected results in the existing tracker before editing. Then implement. Do not stop after proposing options.

The following observations come from [revision c148aef](https://github.com/Appl3Tree/Tenno-Hub/tree/c148aef1cd12df92bb5ed2da58b1e29e86422b8c). Recheck them against the branch you actually use.

- On the deployed build, one ordinary click on Blueprints took the visible catalog from 18,408 to 1,918. A second returned to 18,408. Shift-click from neutral returned 16,490. The underlying category exclusion already works. Make it discoverable and usable through the primary action.
- On the same clean session, **Not mastered** reduced the entire catalog to 907 entries. Mods fell from 1,617 to 0 and Arcanes from 191 to 0. These are reproduction notes. Derive test totals at runtime from the current data, profile and spoiler settings.
- In `src/pages/Codex.tsx`, trace `toggleCategoryPill`, `setCategoryExplicitMode`, the category row, Progress, Filters, active chips, empty states, `applyQueryState`, history and handoff summaries. The page already offers Shift-click, right-click and explicit plus/minus controls. Prime & Availability is a single-choice group.
- Inspect `cycleTagFilterState` in `src/pages/inventory/inventoryClassification.ts` and `FilterTagButton` in `src/pages/inventory/InventoryDetailComponents.tsx`. Inventory and Mods already use related interactions. Prefer a small shared transition function and consistent visual language. Keep page-specific imports and large Inventory dependencies out of the Codex search worker.
- Trace `src/domain/codex/codexTypes.ts`, `codexEngine.ts`, `codexOwnership.ts`, `codexClient.ts` and the search worker. In the reviewed engine, both mastery choices skip every entry outside `equipment_mastery` before checking mastery. Fix the predicate at its source. Appending Mods and Arcanes to rendered results would bypass the rest of the query.
- Follow results into `src/components/codex/CodexResultViews.tsx`, `CodexBulkGoalsModal.tsx`, Dossiers and specialist workspaces. Verify all render paths, including narrow layouts and any newly added since this review.

Compare the primary cycle with direct Include/Exclude controls using the four tasks above. Consider tap count, discoverability, the cost of clearing an inclusion, accidental changes, keyboard use and mobile space. The recommended combination is **cycling on the existing bubbles, direct choices in Filters and one-action removal in the summary**. Use this unless a tested refinement clearly improves it while preserving the requested gestures and outcomes. Keep the familiar layout. Do not add a rule builder, a separate exclusion mode for the whole page or a second full row of duplicate controls.

## 3. Category and Prime controls

### One ordinary activation advances one state

| Current state | Next click, tap, Enter or Space | Result for Blueprints with no other categories selected |
| --- | --- | --- |
| Neutral | Include | Only Blueprints |
| Include | Exclude | Everything except Blueprints |
| Exclude | Neutral | All types again |

Apply this to **every registered category** and to **Available Primes**, **Vaulted Primes** and **Non-Prime**. Keep **All types** and the Prime group's **All** as group resets. They do not cycle. Leave independent single-choice filters such as ownership and release confidence alone.

- The second activation works ten seconds later or immediately. Use normal button activation. Never wait to detect a double-click, add a second transition on `dblclick`, require a long press or bind both touch and synthetic click to the same transition.
- Preserve Shift-click and right-click as shortcuts on category bubbles. From neutral or included they go directly to excluded. From excluded they clear. Apply the same shortcuts to the equivalent Prime bubbles where supported. Keep the behavior local to those buttons. Preserve Shift-click range selection in results.
- Keep the explicit **Include** and **Exclude** actions in Filters for every category. For Prime options, use a cycling label and separate direct actions in the same row if space allows. Expose both actions on small screens as well, without nesting interactive controls. Activating the current explicit choice clears it. Activating the opposite choice switches directly. On touch I can exclude a value directly without first narrowing the results.
- Show the state with a stable symbol, readable text and contrast in both themes. A neutral label, **+ Blueprints** and **− Blueprints** work well. Use plain language in the summary, such as **Exclude Blueprints**, **Exclude Vaulted Primes** and **Hide mastered**. Provide a short visible cue near the controls, such as “Tap to include, tap again to exclude, once more to clear.” Adapt it for keyboard and pointer users.
- Keep the button under my finger. Reserve space for symbols and changing count widths. Keep order, focus, open panels and horizontal scroll stable. Check whether the summary appearing above the row shifts the next target. A swipe, canceled touch, scroll or pinch must leave filters alone. Keep browser zoom available. Avoid remounting a button when its mode or count changes.
- Give each active rule a separate, labeled clear action. Clearing an included chip must immediately restore neutral. I should never have to exclude a value just to remove an inclusion. Keep the distinction between cycling the original bubble and clearing the summary chip obvious.
- Make active exclusions visible when Filters is collapsed and on narrow screens. If space requires overflow, show the hidden rule count and make all rules reachable with one disclosure. Define the badge as the count of active rules managed in Filters, counting each once across duplicate surfaces. Keep search and the separate update picker distinct. Do not let layout preferences inflate the count.

### Composition rules

Within one group, include any of the positively selected values. With no positive selections, start with every value. Subtract only the excluded values. Across groups, require every active group to pass.

`passes = (includes is empty OR includes contains the entry's value) AND excludes does not contain the entry's value`

One value can have one state. Switching its state must be atomic. Keep the choices for every other value, even when an inclusion temporarily makes an exclusion redundant. If I exclude Blueprints, include Weapons, then remove the Weapons summary chip, I should return to everything except Blueprints. Never silently expand an inclusion into exclusions for all other categories.

When a combination returns zero matches, keep the selected controls available. Identify the constraints and offer a way to clear just one. An empty result is valid. Do not silently broaden it, remove a filter, turn it into a loading state or suggest an account import for an impossible combination.

## 4. What Prime & Availability means

Use the existing three recognizable choices as independent, multi-select bubbles. Keep current positive searches possible. A player who just wants to skip vaulted gear should only have to touch **Vaulted Primes**.

| Selection | Expected result after other filters |
| --- | --- |
| Exclude Vaulted Primes | Remove only entries established to be vaulted Primes. Keep available Primes, non-Primes and unrelated items. |
| Include Vaulted Primes | Only confirmed vaulted Primes. |
| Include Available Primes | Only Primes currently classified as available. |
| Include Non-Prime | Only entries classified as non-Prime. |
| Include Available Primes and Vaulted Primes | The union of those two groups. |
| Exclude Available Primes and Vaulted Primes | Keep everything outside those two groups. |
| Include Weapons and Mods, exclude Vaulted Primes | Keep qualifying weapons and Mods. Remove only qualifying vaulted Primes. |

Compute exclusion against the actual matching set. Never implement “hide vaulted” by selecting the other two values. An entry with unresolved status must survive a negative filter unless the excluded condition is established. A positive selection requires evidence of membership. Anyone adding a new status in the future should get the same behavior automatically.

### Check the Warframe meaning before trusting the flag

The reviewed Codex uses `primeState` from `scripts/generate/generateCodexReleaseIndex.ts`. The generator considers a Prime flag or name match and converts a vaulted flag to a boolean. Inventory also has logic in `src/domain/catalog/inventoryFastIndex.ts` and `src/domain/catalog/primeAvailability.ts` that can consider components and World State. Trace what actually reaches each screen. Verify actual differences in membership before changing classifications.

- Compare both paths by canonical ID for the full overlapping catalog under the same frozen inputs. Explain discrepancies. Reuse the authoritative shared resolution rules and fix verified mapping errors affecting this feature. Check disputed facts against current Digital Extremes information, the [Warframe Wiki](https://wiki.warframe.com/) and relevant in-repo sources. Record evidence for actual data changes.
- Keep displayed status and filter membership consistent. When Inventory correctly recognizes a Prime as currently obtainable through active Prime Resurgence, keep it under **Available Primes** and visible when vaulted Primes are excluded. Preserve a distinct Resurgence label or explanation where useful. Preserve underlying vault history. Check rotation start, end, missing live data and stale snapshots. Never treat a missing feed as proof of a rotation change.
- Check completed gear, blueprints, individual Prime parts, mixed-source sets, vaulted relics and similarly named items separately. A vaulted relic is not automatically a vaulted Prime item. A player's stock of a relic, trade listings, a Prime relationship or the word “Prime” in a name cannot by itself prove classification. Test a Primed Mod and an unrelated entry with misleading text.
- Resolve status once per relevant data revision through a compact index or overlay. Use the same snapshot in results, labels, counts and bulk previews. Recompute affected entries on a genuine availability change without resetting the query. Do not make a network request per item, re-fetch World State per click or load the whole Inventory module to filter.

## 5. Mastery is a separate player question

Keep the main choices **All**, **Mastered** and **Not mastered**. Rename an equipment-only heading if it misrepresents the new scope. Selecting **Not mastered** means **hide only equipment confirmed mastered by this player**. Put this short explanation next to the choice.

> Hides mastered gear. Keeps Mods, Arcanes and other items without mastery.

When **Not mastered** is selected, reveal one optional **Mastery-eligible equipment only** checkbox, off by default. This preserves the old focused view for mastery farming. Make its effect visible in the active summary. Clearing that refinement returns to broad **Not mastered**. Switching to **All** or **Mastered** clears the refinement. Re-entering **Not mastered** normally starts broad. Restoring a saved query restores its exact scope.

| Entry state | All | Mastered | Not mastered | Not mastered with equipment only |
| --- | --- | --- | --- | --- |
| Equipment with confirmed lifetime mastery, even if sold | Keep | Keep | Hide | Hide |
| Eligible equipment with incomplete mastery | Keep | Hide | Keep | Keep |
| Eligible equipment with no reliable player history | Keep | Hide | Keep | Keep |
| Item without mastery, including Mods and Arcanes | Keep | Hide | Keep | Hide |

Use the canonical eligibility and lifetime mastery rules, including aliases, variants and the existing over-level equipment checks. Confirm that eligibility covers the intended records. A Codex entry's Mastery Rank requirement, current ownership, amount in stock, current rank after applying Forma, goal status, Mod rank and Arcane rank do not establish lifetime mastery. Never copy a finished item's mastered status onto a blueprint or part.

Maintain separate states for mastery eligibility, confirmation and absence of evidence. Keeping a Mod visible does not give it an “Unmastered” badge or put it in a mastery denominator. If history is incomplete, keep that uncertainty visible where progress is shown. A fresh profile with no confirmed mastery should see exactly the same IDs under **All** and broad **Not mastered**, assuming everything else stays fixed. Do not force an import. Verify that loading or updating a profile changes the matching IDs correctly without touching saved player data.

## 6. One query across all views

Use a typed state transition and a single authoritative filtering path. Keep defaults, normalized equality, URL parsing, serialization, saved context, cache keys, worker messages, main-thread fallback and rendering in agreement. Keep transitions pure and prevent duplicate history writes during React replays. Resolve rapid input from the latest state. A delayed search commit or stale worker response must never restore an old filter.

### Shareable links and compatibility

Retain existing `cat` and `xcat` comma lists. Support a list in `avail` and a corresponding `xavail` for exclusions. Continue reading old single-value `avail` links. Preserve old `mr_state=unmastered` links as the equipment-only view with the refinement visibly enabled. Update in-app producers so an ordinary new **Not mastered** choice always opens the broad view. Use `mr_state=hide_mastered` for the new broad action. Retain `mr_state=mastered`. Prefer these simple encodings unless the current repository already has an equivalent stable convention.

These are example target routes for the finished build.

| Intent | Route |
| --- | --- |
| Everything except Blueprints | `#/codex?xcat=blueprints` |
| Everything except Vaulted Primes | `#/codex?xavail=prime_vaulted` |
| Both Prime groups | `#/codex?avail=prime_available,prime_vaulted` |
| My combined Update 42 search | `#/codex?update=42&xcat=blueprints&xavail=prime_vaulted&mr_state=hide_mastered` |
| Legacy mastery farming link | `#/codex?mr_state=unmastered` |

- Normalize duplicates, whitespace, empty values, encoded commas, repeated parameters and unsupported keys safely. Use stable registry order. For a malformed URL putting the same value on both sides, keep the existing category parser's inclusion priority and apply it consistently. Normal user actions always replace the previous state for that value. Omit neutral defaults. Test parse, serialize and parse again.
- Keep search, release families, exact patches, newer/older ranges, release confidence, ownership, goals, grouping, sort, Grid and List compatible. Preserve explicit view selection on reload even with a different saved preference. Keep player IDs, inventory contents and personal progress out of shared links.
- Each deliberate bubble change creates one reversible history step. A transition from included to excluded must never put an intermediate neutral query in history. Test Back, Forward, reload, pasting a link, opening and closing a Dossier and returning from Inventory, Mods and Arcanes. Restore the filter summary, scroll and focus when the target still exists. If the focused item has disappeared, move focus predictably to the next result or the relevant controls. Pass only supported values to a specialist workspace and retain the complete Codex return state.
- **All types** clears only category rules. **All** in Prime clears only Prime rules. **All** in Mastery clears mastery and its refinement. **Clear all filters** restores the established Codex defaults while preserving the chosen view. Synchronize any pending search input with these actions.

### Results, counts and actions

- Keep spoiler restrictions ahead of search, counts and grouping. Category option counts reflect the other filters before category selection. If Prime counts are shown, follow the same principle for that group. Distinguish counts of potential matches from final results. Use clear wording such as “matches” where “available” could be confused with whether a Prime is obtainable.
- Preserve the stable ownership breakdown when toggling Owned, Missing or Unknown. Compute final matches, release totals and eligible missing IDs from actual filtered entries before presentation grouping. Keep progression denominators meaningful. Check every number against independent calculations.
- The Progress row currently hides categories with zero matches. Keep active category controls usable even when they reach zero. In particular, someone cycling a Progress control must have a reliable third activation and a stable focus target. Avoid shifting a different button under the pointer when earlier categories disappear.
- Grouped results must never bring back a hidden parent as an ordinary result. Keep eligible children visible. Use a neutral group label or a matching child for context when a parent is explicitly hidden. Exclude context-only parents from match totals, selection, keyboard actions on results and bulk goals. Keep linked recipes and Dossier details intact.
- Reconcile visible and range selections, **Select visible**, **All Matching Missing**, preview and final commit against current eligible IDs. Prevent a hidden item from entering an action through a stale selection or an earlier preview. Recheck eligibility on commit. Preserve existing goals. Filtering alone must never write account, inventory or goal changes.

## 7. Prove the result with exact IDs

Create a deterministic fixture with these fictional IDs under the same release family, all spoiler-visible, with search and unrelated filters neutral. Put rows in different patches inside the family. Add separate controls immediately before and after the family boundary. Keep boundary controls out of the following expected sets. These are test cases, never production overrides.

| ID | Entry | Prime status | Player state |
| --- | --- | --- | --- |
| A | Weapon | Non-Prime | Owned, mastery incomplete |
| B | Warframe | Non-Prime | Mastered, later sold |
| C | Mod | Non-Prime | Max Mod rank, mastery inapplicable |
| D | Arcane | Non-Prime | Missing, mastery inapplicable |
| E | Blueprint for B | Non-Prime | Mastery inapplicable |
| F | Weapon | Vaulted Prime | Mastery incomplete |
| G | Warframe | Available Prime | Confirmed mastered |
| H | Weapon | Available through active Prime Resurgence | Mastery incomplete |
| I | Blueprint for F | Vaulted Prime | Mastery inapplicable |
| J | Component for G | Available Prime | Mastery inapplicable |
| K | Companion | Non-Prime | Eligible, no reliable mastery history |
| L | Component | Unresolved Prime classification | Mastery inapplicable |

Assert the complete matching ID set in each independent case. Test the documented sort separately. When grouping is enabled, compare the underlying matches and separately assert which rows are visible as context.

| Rules within the selected update | Exact expected IDs |
| --- | --- |
| All | A B C D E F G H I J K L |
| Include Blueprints | E I |
| Exclude Blueprints | A B C D F G H J K L |
| Exclude Blueprints and Components | A B C D F G H K |
| Include Vaulted Primes | F I |
| Exclude Vaulted Primes | A B C D E G H J K L |
| Include both Prime groups | F G H I J |
| Include Available Primes and Non-Prime | A B C D E G H J K |
| Mastered | B G |
| Not mastered | A C D E F H I J K L |
| Not mastered with equipment only | A F H K |
| Exclude Blueprints, exclude Vaulted Primes, Not mastered | A C D H J K L |
| Same combination, also exclude Mods | A D H J K L |
| Include Weapons and Mods, exclude Vaulted Primes | A C H |
| Include Mods, Not mastered with equipment only | Empty |
| Exclude Blueprints, exclude Vaulted Primes, Not mastered with equipment only | A H K |

Make the journey observable. From the combined result, excluding Mods removes C alone. Clear that exclusion and C returns. Remove **Hide mastered** and B and G return while E, F and I stay hidden. In a separate test, change H from active Resurgence to confirmed vaulted using a new frozen snapshot. Only H should leave the combined result. Changing the player's status on A to confirmed mastered must remove only A from the original combined result.

## 8. Quality gates

### Automated correctness and real data

1. Add regression tests that demonstrate the current failures before implementing the fix. Extend the suite around `src/domain/codex/__tests__/codexEngineAndOwnership.test.ts` and add targeted component and browser tests. Keep expected results independent of production helpers.
2. For every registered category and Prime value, cover each starting state, each ordinary activation, both direct actions, shortcuts, group reset, one-chip clear and global reset. Verify three activations restore the same normalized filters and IDs. Exercise different action orders, case conflicts and clearing the last positive while a negative remains.
3. Exhaust the 27 combinations for the three Prime values across all four mastery scopes (108 combinations before adding category cases). Include all pairwise category states, several simultaneous exclusions, all categories excluded, all categories included, mixed includes and excludes, and new categories discovered from the registry. Preserve the distinction between an empty result and a neutral query.
4. Independently enumerate every current canonical ID under each individual category and Prime inclusion and exclusion, each mastery scope and the combined searches. Compare missing and extra IDs in both directions, duplicates, stable order, per-group counts, eligibility and overlay behavior. Prove that single-value include and exclude sets are disjoint and together cover the same otherwise-filtered baseline. Verify the builds with the worker enabled and with the fallback forced.
5. Run real Update 42, another release family, an exact hotfix, newer and older bounds, a search term, goals-only, ownership filters and grouped variants. Check boundaries and incomplete release records against the existing release contract. Test clean, partial, rich, zero-quantity and updated synthetic profiles. Cover aliases, over-level equipment and spoiler protection. Use isolated data for all writes.

### Rendered QA and accessibility

- Test the production build in **Chromium and WebKit** on desktop and with touch emulation. Use both themes, Grid and List, compact phones down to 320 CSS pixels, common phone widths, landscape, tablet and wide desktop. Check text enlargement, 200% zoom, reduced motion and keyboard-only use. Physical devices add evidence when available.
- Actually activate every filter value, direct plus and minus, summary removal, reset, overflow, Progress shortcut, drawer, close and recovery action. Exercise related fields and controls with search text, pending debounce, results in flight, zero results, error recovery and history traversal. Test two quick ordinary taps at the same coordinates and two separated taps. Locator clicks that follow a moving chip can hide a mobile defect.
- Verify visible names and accessible descriptions convey the group, option, state and next action. A suitable announcement is “Blueprints, included. Activate to exclude.” Use native controls and correct semantics. The current mixed pressed state alone cannot convey exclusion. Keep visible focus, adequate contrast and generous hit areas. Target 44 by 44 CSS pixels for touch. Announce settled counts politely without reading the entire result list after each tap.
- Exercise virtualized scrolling, first and last matches, Dossier open/close, nested children, selection and bulk previews. Verify every applicable result through the existing exhaustive record coverage and rendered checks. Use deterministic resumable batches for repeated cases. Assert actual outcome and record identity. Never rely on the first viewport, a screenshot alone or total counts alone.
- Capture and inspect before/after screenshots of neutral, included, excluded, combined, equipment-only and empty states. Include the filter panel open and closed, both themes, a narrow phone and a desktop. Fix clipped labels, lost focus, horizontal page overflow, ambiguous exclusions and unstable placement. Check keyboard tab order, Escape and focus return for overlays. Check browser errors, failed assets and stale data. Clearly separate automated accessibility checks from any actual screen-reader testing.

### Speed and delivery

Use the real catalog and a production build. Measure the base and candidate in the same environment. Separate cold load from warm interactions. Measure at least 30 warm repetitions per key action and report median and p95 from activation to visual feedback and to the correct settled results. Target p95 feedback within 100 ms and settled local results within 200 ms on desktop and 300 ms on the documented mobile test profile. Honor stricter project budgets. Investigate regressions, unnecessary index loads, repeated scans, main-thread stalls, stale flashes and memory growth. Do not weaken the measurements to pass.

Use the repo's current package manager and protected checks. At the reviewed revision these include `npm run lint`, `npm test`, `npm run build`, `npm run audit:codex-releases`, `npm run verify:codex-records`, `npm run verify:tracker` and `npm run test:e2e:smoke`. The default test command skips exhaustive tags. Run the applicable exhaustive tests and the new browser matrix explicitly. Provide a repeatable repository command for the Codex filter checks. Keep existing app-wide release gates intact. Check Inventory, Mods, Arcanes, Goals and other consumers for shared-code regressions.

## 9. Execution and sign-off

- Keep a durable record in the existing repository tracker and development-only dashboard. Track planned, active, blocked, implemented, verified and released work with the tested commit, data revision, expected and actual IDs, browser evidence, performance and next unverified case. Keep test data and development tooling out of the production bundle.
- You may coordinate focused agents for query semantics, Warframe classification, UI and independent QA. Assign clear ownership. Have someone challenge the expected sets and the final diff independently when possible. Integrate and verify their work yourself.
- Make sound implementation and design decisions autonomously. Use `/skill:grill-me` when available for genuinely unresolved decisions. Ask before removing a capability or changing hosting, cost or privacy. Preserve unrelated work and real player saves. Avoid incidental rewrites, pointless comments, hardcoded catalog totals, name-based exceptions, flaky retries presented as passes and superficial implementations.
- Run every required gate on the final candidate. Reconcile missing, failed, skipped, stale and inconclusive cases. Keep working on independent tasks during blockers. Report exact remaining work if a genuine dependency prevents completion. Do not call an audit, a prototype, an open PR or a partial pass complete.
- Follow the repository's protected PR process. Automatic merge and deployment are authorized once all agreed checks and reviews pass. Identify the rollback build first. Verify the deployed revision, fresh and cached loads, direct links and the combined journey live on desktop and mobile, read-only. If the release fails, restore the prior known-good build, verify recovery, fix the issue and repeat validation.

Finish with a concise walkthrough of the four player actions, before/after evidence, the exact membership checks, measured speed, remaining limitations, PR, commit and verified deployment. The decisive test is whether a player can hide Blueprints, Vaulted Primes and mastered gear together, retain every other qualifying entry and reverse any one choice without losing the other two.
