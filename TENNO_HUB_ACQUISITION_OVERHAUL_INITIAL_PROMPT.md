# Codex kickoff — Acquisition overhaul

Start a new dedicated workstream for the comprehensive acquisition-source overhaul in `Appl3Tree/Tenno-Hub`.

Read `TENNO_HUB_ACQUISITION_OVERHAUL_CODEX_GOAL.md` in full; it is the authoritative specification. If the file is attached rather than present in the checkout, preserve a copy in the worktree so it survives context recovery. Use the latest repository instructions and current main, not an assumed historical snapshot.

Farming Planner was released through PR #473 (merge `ec19f30a`). Its shared allocator, canonical item/recipe identities, approved global AlecaFrame contribution, private local inventory import, and progression/access semantics are a foundation to preserve. Do not redo that project or unrelated Build Planner work.

My objective is complete, accurate, maintainable acquisition information for **every** legitimate item, including all existing and missing routes. No final unknown acquisition classifications are acceptable. Research every unresolved record and verify already-known acquisitions using official drop tables and Warframe Wiki evidence. Correct duplicates, incorrect/missing probabilities, costs, quantities, rotations, availability and prerequisites. Keep genuinely undocumented rates distinct from unknown acquisition. Do not guess. Unavailable/retired/out-of-rotation acquisitions must be called out and excluded from every farming recommendation; only mention player trading when it is the sole verified remaining way to obtain an item. Preserve owned vaulted relic opening. Improve acquisition UX across consumers, not merely generated data.

Begin implementation now:

1. Read the applicable AGENTS.md and data/architecture/workflow instructions. Read the current acceptance and architecture sections of the released Farming Planner documents and inspect relevant code/tests. Inspect git status, worktrees, latest main and pending changes; start an isolated feature branch without disturbing unrelated work.
2. Establish a machine-generated baseline over the **entire canonical item universe**, including rewards, recipes, currencies and non-displayable dependencies, with exact-ID and source-family diagnostics. Reproduce concrete duplication, missing chance, unknown acquisition, missing alternative and unavailable-source defects. Record current validation results and existing regression debt. Do not rely on old reported 5,998 displayable-ID counts as the total catalog.
3. Create the persistent status, audit, architecture, validation files and resumable exact-ID research ledger/queue prescribed by the goal. Start with a bounded, high-impact source-family batch; create actual data/schema/ingestion corrections and matching tests. Do not stop after making the plan or baseline.
4. Progress through all milestones, including every item/source family, evidence-backed manual corrections that survive refresh, shared recommendation eligibility, UI improvements, full-corpus verification and review-ready PR. Use the in-app browser for production preview testing. Preserve privacy and existing approved data boundaries.
5. Manage context actively: keep the status file concise and current, commit meaningful batches, record exact work queue/cursor, reviewed evidence, test outcomes, decisions, and next commands before compaction. On each resumed turn, read the status and relevant ledger shard, then continue the exact next task. Don't repeatedly load huge datasets or restart finished research. Ask only for decisions that aren't already established, and continue independent work when blocked.

No coverage percentage, arbitrary batch limit, existing route alone, or unverified “unavailable” classification satisfies completion. If credible evidence is genuinely inaccessible, document the exact unresolved identity or field, why the evidence is missing, and the next method of investigation; never invent the result or treat the goal as finished. Maintain the explicit zero-unknown-acquisition gate.

Keep the PR unmerged and undeployed until I explicitly approve release. The previous Farming Planner exception and deployment approval are not blanket authorization for this project.

Start with the first concrete baseline/reconciliation task and continue autonomously as long as meaningful progress is possible. Report milestone changes, not repetitive summaries.
