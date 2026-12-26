# Delegation & Evidence Playbook

Applies to the audit at [`23e82def`](https://github.com/Appl3Tree/Tenno-Hub/commit/23e82def6ab5e8e79411671feca5285447d14113) and to future implementation **only after approval**. The parent owns the decision tree, baseline, cross-slice contracts, integration, final evidence and disposition of every finding. Parallelize independent work; never parallelize edits to a shared contract.

## Audit roles and ownership

| Slice | Read-only first pass | Future write boundary | Handoff invariants |
|---|---|---|---|
| Global Shell, navigation, Dossier, shared workspace | `scout`, design/QA review | `src/app/`, shared workspace/search/dossier; shared theme + dialog owner | Canonical hash/aliases, direct vs in-app detail, focus and back stack, local-before-cloud precedence, spoiler redaction. Publish contracts before route work. |
| Command | `scout`, current-source World State evidence | Dashboard, World State and their helpers | One occurrence ID, authoritative expiry and freshness; Dashboard/bell/page agree. Shared World State cache owned once, not forked by an adapter. |
| Progression | `scout`, verified game source and schema review | Goals, Mastery, Prerequisites, Syndicates, Intrinsics, Challenges, Account Profile, Handbook | Gate resolver, Mastery formula and provenance owned by named domain owners. Never encode a display string as a data identity. |
| Collection and Star Chart | `scout`, browser and a11y reviewer | Codex, Inventory, Mods, Arcanes; separate Star Chart slice when disjoint | Dossier and ownership contracts consumed, not rewritten. One owner for ranked quantity updates and one for Star Chart graph/reward metadata. |
| Planning | `scout`, domain/performance reviewer | Farming, Relics, Build Planner as three independently assigned slices | Same active-goal set and constraints across planners; no duplicate scoring or acquisition model. Worker protocol/final rescoring supplied before planner UI work. |
| Mini-games | `scout`, puzzle rules/evidence reviewer | Portau/Komi and their respective engines | Deterministic synthetic sequences. No claim that hidden in-game CPU strategy or randomness is reproduced. New solver Worker contract owned once. |
| System and Data | `scout`, security reviewer | Imports/Settings/Diagnostics; separate owner for generated data and scripts | Destructive operations previewable and recoverable; scope switching, backup version and exact-ID migration semantics specified once. |
| Infrastructure & Security | `security-reviewer`, defensive and read-only | Distinct Firestore, extension, Pages/CI and data-source slices | No third-party write/probe without separate scope. Rules/extension/host changes have individual promotion and rollback. No exploit artifacts or real-account recordings. |
| Performance, QA and Docs | `reviewer` or read-only scout; parent runs browser | One performance-contract owner, independent QA reviewer, one documentation custodian | Run exact candidate on same corpus and harness; explicitly differentiate initial render, settled route, interaction, and production readiness. Archive no doc until open obligations are accounted for. |

## Work packet

Each assignment is a self-contained contract: ledger IDs; pinned candidate SHA or exact approved patch; intended audience; owned paths and explicit non-goals; shared inputs/state/navigation contracts; evidence anchors; workflow and input boundaries; named verification; and remediation for known stale/inapplicable tests. Write one durable receipt per result, not a prose status in chat alone. A receipt carries path/test IDs, observable expected and actual, scenario and profile/theme/viewport, method (`static`, `browser`, `unit`, `game-source`, `infrastructure`, or `inference`), environment/artifact identity, owner, and disposition. Preserve rejected alternatives and stale evidence separately. Redact account IDs, tokens, private Riven data, URLs with player identifiers, authenticated logs and payloads. Do not publish security proof-of-exploit instructions.

- Source branches: `scout` for read-only discovery in unknown areas; reviewer/security-reviewer for targeted review. Future code writers use disjoint isolated checkouts where changes overlap in time. Parent assigns one owner for `store`, shared types, Worker protocol, lockfiles, generated catalogs, CI and exports. A page agent reports a shared-contract change request; it does not introduce a shim in its slice.
- Independence test: two agents can land together only if they touch disjoint files and consume an already decided contract. If one result changes the other's input contract, finish and verify that contract before delegating consumers. Do not promise zero conflicts; run the cross-route tests after integration.
- Gates: agents run only scoped checks on owned code after their edits, never a competing full build or suite. Parent runs once on integrated candidate, using the smallest checks that cover each requirement and caller; slow optimizer and exhaustive corpora stay separate, serial and explicitly justified. Never use a historical green aggregate to promote a changed slice.
- Changes: update assertions on consumer-visible behavior in the same patch, use language-server references for exported changes, preserve canonically keyed saves, and remove superseded callers when a contract changes. Keep other people’s work intact; if later instructed to commit, use the selective commit namespace and the project's pre-commit type gate.

## Skill routing

| Trigger | Use | Output |
|---|---|---|
| Material UX, release, privacy, game-mechanics or architecture tradeoff | `grill-me` (this audit's approved design used it) | One decision at a time, recommended answer, what code/official evidence already decides, decision log updated. |
| Reported broken control, score discrepancy, stale data or regression | `diagnose` | Minimal reproducible case when the cause is not evident, hypotheses, root cause and consumer-visible regression. Never rerun a reported slow full case just for a baseline. For security, use defensive control verification only. |
| Multiple plausible interactions/layouts; needs actual hands-on feedback | `prototype` after approval | Throwaway variant in an isolated checkout, explicit state semantics, keyboard/touch proof; delete after decision. No prototypes as production shims. |
| User requests a durable reusable workflow or an agent transition | `create-skill` or `handoff` respectively | Read the requested skill first. Create only what was requested; a handoff points to ledger IDs, evidence and next verification instead of duplicating the plan. |

## Integration and promotion workflow

1. Pin candidate and route/source manifest; record differences from the previous validated baseline. For clean audits mint synthetic beginner, imported veteran and constrained/error fixtures. Authenticate only in authorized emulators/staging with synthetic accounts. Cache and optional integration modes are part of the evidence identity.
2. Wave 0 closes incorrect/destructive behavior and defense gaps before design polish. Wave 1 lands shared dialog, naming, routing, theme, state selectors and performance contracts. Waves 2–4 apply work-mode slices in dependency order; QA rechecks every affected hop. Wave 5 reconciles docs and presents optional features for separate approval.
3. Coverage join: `route/section → control/copy/field/state → test obligation → outcome → finding or accepted disposition`. A discovered element is **not** a exercised interaction. Keep pending, blocked, out-of-scope-by-decision and historical statuses separate. If a source changed, mint new evidence paths or say not applicable; never silently relabel the old outcome.
4. Freeze candidates; bind the review to the exact app bundle, media/data manifests, and separately versioned infra. Implement a rollback rehearsal maintaining save/URL compatibility. Deployment, production smoke, extension packaging and Cloudflare/Firestore promotion are future approved steps, not part of this audit.
5. Don't lose issues: parent deduplicates by root cause, preserves all affected routes, retains the later superseding receipt, and records any accepted risk with accountable owner, rationale, deadline and re-open trigger. New feature proposals are not release prerequisites by default.
