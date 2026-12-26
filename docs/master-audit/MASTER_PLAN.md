# Tenno-Hub production audit and implementation plan

**Audit baseline:** [`23e82def6ab5e8e79411671feca5285447d14113`](https://github.com/Appl3Tree/Tenno-Hub/commit/23e82def6ab5e8e79411671feca5285447d14113), detached from `origin/main`. **Deliverable:** audit evidence, coverage inventory and implementation plan. No product fixes, data refreshes, production writes, deployment, commits or destructive cleanup of existing work. This is not a release sign-off.

## Index

- [Finding and decision ledger](ledger.json) — one ID per obligation, with tier, state, evidence, implementation owner, gate and dependencies.
- [Route and control review map](inventory/SURFACES.md) · [authored control/copy inventory](inventory/source-elements.jsonl) · [source manifest](inventory/source-receipt.json) · [browser evidence](inventory/BROWSER_EVIDENCE.md) · [576-cell browser receipt](inventory/browser-matrix-receipt.json).
- Six passes: [engineering](passes/01-developer.md), [design](passes/02-design.md), [Warframe accuracy](passes/03-warframe.md), [defense](passes/04-security.md), [performance](passes/05-performance.md), [QA and accessibility](passes/06-qa-a11y.md).
- [Documentation reconciliation](DOCS_RECONCILIATION.md) · [delegation playbook](DELEGATION_PLAYBOOK.md).

## Approved boundaries

| Decision | Contract |
|---|---|
| Work now | Run the static and browser audit, preserve findings, plan subsequent waves. User reviews before app/infra work. |
| Complete scope | All 23 canonical paths, Dossier and global UI, cross-route/domain logic, Zustand saves and migrations, Web Workers, Firebase/Firestore, Cloudflare Worker (whether or not still used), extension, build/CI/release, acquisition and catalog feeds, Markdown. |
| Runtime | Disposable, unsigned-in browser profiles only. Fresh beginner plus populated imported veteran. 360×800, 390×844, 768×1024, 1280×720, 1920×1080 and 2560×1440; both themes. 2560×1440 is a wide desktop check, not proof at a 21:9 ratio. |
| Accessibility | WCAG 2.2 AA target, plus 44px coarse-pointer design aim; reflow at 320 CSS px, real zoom, screen reader, forced colors, reduced motion, focus visibility, non-drag alternatives and accessible names are separate acceptance gates. RC cannot infer conformance from lint or headless heuristics. |
| Design | Keep Tenno Modernism dark-slate/violet/gold/teal identity and light variant. Shared typography, controls, density and states before route-level polish. No broad rebrand by default. |
| Feature ambition | Must-Fix, High-Value Polish, and Optional Feature Roadmap. Optional ideas remain proposals. A blocked/deferred feature is not erased or counted as a verified feature. |
| Warframe scope | Plan current shared Build Planner math, correctness, latency and explanations. Defer individual weapon/mod mechanics. No synthetic IDs for uncorroborated game entities; no guessed probabilities, ranks or vendor gates. |
| Security | Defensive review across all production boundaries and clear deploy/rollback steps. Public read-only sources and npm advisory lookup allowed. No real accounts, secrets, exploit development, production mutation or intrusive testing. |
| Storage | This directory is the new audit register; the existing `docs/product/` tracker and its CI contract are unchanged. Preserve historical receipts and unresolved issues before archiving anything. |

## Evidence boundary: upstream, not the outer checkout

The initial local candidate was based on `6dd2c6e` with dirty acquisition, data and UI work. That candidate and pre-existing `dist/` were discarded as release evidence after the revision check. The upstream delta includes extension **1.1.0** (explicit `cookies` permission, auto identity and recurring sync), removal of the proxy Settings card, public World State fallback and synchronized activity surfaces, Foundry changes and Dossier projections, market Plat/Ducat data, six-realm Star Chart and node-reward owned/mastery/quantity controls. Audit those current contracts; don't re-propose them as missing features. The Windows checkout initially hit a long evidence filename; a short temporary worktree with command-scoped `core.longpaths=true` succeeded. The outer checkout was not reset, cleaned or staged. All source references here are repository-relative against the pinned revision unless marked historical.

### Evidence vocabulary

- **Confirmed static:** source shows the behavior or deterministic mismatch; runtime confirmation is separately recorded. **Observed:** the actual pinned artifact rendered or executed the named UI transition. **External-source verified:** official patch/DE drop table or cited source resolves a game claim, not native game telemetry. **Hypothesis:** a plausible issue that still needs a narrow repro. **Historical:** prior commitment/result, not current sign-off. **Blocked/Deferred:** authority, environment or product decision forbids closure now; specify the re-open rule.
- Inventory IDs are `path:line:column:kind`. Literal, bound expression and interactive node are separate entries. A dynamic repeated row is a template; identity, data partitions and variants are checked at their canonical data boundary, not by duplicating the rendered copy thousands of times. Generated content needs separate exact-ID/item-to-source/source-to-item evidence. Static inventory and a route render do **not** equal a test of every control or every tab state.
- Scope includes error states, no-results, missing permission, stale/offline/partial APIs, alternate identity/rank, mobile-only controls, slow loads, nested modal and hash navigation. Any obligation without current proof stays open. No “100% tested” statement from a partial matrix or a previous SHA.

## Pass order and handoffs

| Pass | What must be inspected | Durable result |
|---|---|---|
| 1. Engineering | Canonical route/state/source flow, every field and mutating action, boundaries, persistence, effects, caller propagation and recovery | Contract violations and exact acceptance oracles; observed vs inferred failure separation. |
| 2. Design | Hierarchy, wording, layout and component states across responsive/theme/profile contrasts | Per-area decisions; shared token/interaction changes before page-specific visual polish. |
| 3. Player | Beginner to Legendary/Steel Path; patch, source, recipe, odds, rank, reset, spoiler and optimizer boundaries | Patch-scoped findings and source provenance; tiered ideas; unsupported or contradictory facts explicitly blocked. |
| 4. Security | Data/identity flow, trust/auth/storage, least privilege, availability, privacy/support output, infrastructure and build integrity | Defensive findings, applicable trust matrix, rollout/revert constraints and synthetic negative/positive control acceptance. |
| 5. Performance | Cold/settled payload and CPU, warm journeys, clock/selector invalidation, Workers, cancellation, retention and graceful failure | Measured baseline separate from code-level risk; exact preserved outputs and testable budgets. |
| 6. QA | Browser route matrix and focused interactions, manual hardware/AT, source/display reconciliation, full state obligations and test debt | Register `covered` only with runnable evidence; matrix and blockers live next to the plan. |

An independent owner reviews each pass result against current source. Dependencies determine reviewable batches. A shared-contract defect belongs to one ledger entry with all consumers named, not independent page implementations.

## Future implementation waves (not authorized by this audit)

| Wave | Goal and scope | Promotion conditions |
|---|---|---|
| **0 — Correctness and trust** | Triage privacy and data loss first; freeze identity/scope boundaries; fix confirmed player-facing source/flow correctness, misleading eligibility and unsafe/destructive actions. Stage infra changes separately. | All P0/P1 have current proof of closure or explicit non-release disposition. Reversible save and cloud path; no hidden or silent loss; corrected data affects every direct consumer. |
| **1 — Shared foundations** | Shared dialog/focus/layering, tabs/disclosure/input patterns; route+state snapshots, shared filters/ownership/source semantics; perf instrumentation, lazy boundaries and selected workload budgets. | Keyboard/touch/visual samples for shared primitives; static dependent checks; rule/data invariants and byte/runtime no-regression evidence. |
| **2 — Command and progression** | Dashboard/Bell/World State/reset parity; Goals/Mastery/Prerequisites/Syndicates/Intrinsics/Challenges/Account/Handbook. Compact novices' path and explicit expert evidence. | Shared clock and source authority contract; live item occurrence isolation; player-state and locale edge matrices; spoiler redaction verified across discovery paths. |
| **3 — Collection and navigation** | Codex, Dossier, Inventory, Mods, Arcanes, Star Chart and platform-appropriate collection ergonomics. | Dossier direct-link and specialist round trips, high-density view semantics, real source/recipe identity and ownership parity. All six realms' major modes and icon/status contrasts. |
| **4 — Planning, games and system** | Farming, Relics, Build Planner/shared math, Portau/Komi and account/import/settings/diagnostics. Disjoint owners once store, Worker and share contracts freeze. | Exact simulator and scoring invariants; reversible import/merge/replace persistence; capacity/owned-rank checks; accessible board and keyboard/drag equivalent; bounded render paths. |
| **5 — Documentation and approved features** | Move living material into authoritative guides; archive superseded receipts after references migrate. Present optional features by player value, dependencies and verification burden. | Each old task classified before moving a file. New product/infra features need a separate acceptance cut and approval; do not block the core release on optional work. |

### Definitions of done and release separation

1. Every ledger item has a sole owner and open, blocked, historical, optional or verified disposition; every affected route/caller and existing assertion is traced. A high-severity failure can't be marked fixed only by renaming copy or increasing a timeout.
2. Candidate SHA, artifact digest, data and media versions, browser engine, synthetic input version and expected results are recorded. Run scoped unit/contract checks after final edits; unit proof for named edge values and direct callers, plus actual UI render/interaction where a user sees the change. Run slow suites and release benchmark corpora only when the targeted changes justify them; no substituting an earlier pass result.
3. Stage with no dev-only hooks/artifacts, correct runtime CSP and public docs, isolated auth/rules evaluations, save rollback, backup/restore proof, least-privilege verified supply chain. Then, if authorized, release through the protected workflow; smoke the exact published build and verify fallback/stale-chunk behavior.
4. Keep pending evidence visible: authenticated cloud/Drive and extension install lifecycle need dedicated synthetic staging, assistive technology and physical touch need manual receipts, maintained live feed behavior needs an unmocked read and a deterministic fixture, and slow-run p95 needs repeated matched conditions. Rollback owner and trigger before a deployment.
