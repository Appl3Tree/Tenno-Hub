# Farming Planner correctness and performance benchmark

Updated: 2026-12-14
Status: correctness baseline extended through M3; no planner response-time or mobile performance claim made. The latest validated Vite phase completed in 22.32s after TypeScript compilation and transformed 1,007 modules; this is build timing, not planner runtime.

## Correctness oracle

The primary small-case oracle will exhaustively enumerate legal recipe/acquisition choices for synthetic goals and compare total outstanding item quantities, shared stock use and eligible source contribution. It must include alternatives, reusable blueprint ownership, consumed ingredients and batch leftovers. Larger-catalog comparisons will use exact-ID invariants and stratified generated cases.

## Baseline behavior and M1 result

- At `fd9ed145`, the Rhino Prime synthetic goal returned the frame main blueprint plus part output/resource requirements but omitted the exact three nested part blueprint identities.
- Milestone 1 now passes exact-path requirement assertions for all three Rhino Prime parts. It also covers a WeaponParts blueprint through its exact non-self `resultItemType` relation, replacing the directory-prefix exception.
- M2 now resolves intact Relic reward labels to exact reward IDs and scores those IDs. The three Rhino Prime part-blueprint rewards are verified in the generated route index.
- Current Farming view is the Requirements route. It computes flat requirements and source overlap from separate functions; it has no single recipe-choice allocation trace.
- M1 item and recipe normalization still produces 20,260 item identities and 1,326 recipes with zero blocking integrity warnings. The M2 local acquisition overlay adds 38,250 ambiguous/unmatched reward-label diagnostics. Both are local-only; they are ingestion correctness evidence, not planner runtime or deployed data-load performance.
- No benchmark harness has measured planner response time, data-load time, memory or mobile behavior yet.

## Milestone 2 data pipeline footprint

- `npm run generate:normalized-acquisition` completed in 6.76 seconds on the latest desktop run. It produces 42,746 exact-ID public routes: 41,736 from 55,840 considered WFCD/Wiki rows, 581 explicit visible Overframe Market prices, and 429 exact maintainer mappings. Exact-context reconciliation removes 510 duplicate rows and retains 68 same-priority probability disagreements as unknown. Four checked source contexts match the current DE table, but this is not full-corpus parity. The alias corpus now includes exact identities from WFCD `All.json`, which increases resolved source rows by 7,581 versus the first M2 pass while retaining newly exposed name collisions as ambiguous. Two consecutive regenerations are byte-identical across the gzip route snapshot and all three generated indexes/reports.
- The first formatted route artifact was 87,174,316 bytes. Importing it as JSON caused `tsc -b` to exhaust Node's 4 GB heap. The current route artifact is gzip-compressed at 6,276,637 bytes and is fetched only when structured routes are requested. Static exact-Relic and route-source indexes are 569,240 and 500,171 bytes respectively. The generated route audit records all 76 catalog-category counts; exact route rewards intersect 2,697/5,998 displayable items, with 1,836 additional route IDs belonging to non-displayable blueprint/intermediate targets. Among the 3,301 displayable items without routes, 7 have explicit unavailable evidence and 3,294 remain unclassified gaps.
- The production build succeeds with this split; the route snapshot does not appear in the static TypeScript import graph. Current gzip size is a transfer artifact size, not decoded heap usage or browser load timing.
- The optimized local AlecaFrame replay completed in 7.87 seconds with 20,260 items, 1,326 recipes and 61,172 routes. Its result remains ignored and local-only. The prior unoptimized replay was stopped after several minutes during repeated relic evidence merging; the Set-backed provenance dedup removed that hot path.
- These measurements do not establish Farming Planner recomputation or mobile responsiveness. M5 must record browser decode/load timing and memory where measurable.

## Measurement plan

Establish deterministic workloads before optimization:

1. Tiny exact cases: Rhino, Rhino Prime, Trumna, Aklex, Forma, a directly farmable resource with an optional recipe, a reusable blueprint and a multi-yield recipe.
2. Shared-stock cases: two goals each needing three Orokin Cells with four owned; shared intermediates; batch leftovers; pending crafts kept separate.
3. Source cases: independent rolls, mutually exclusive rotations, conditional and unknown probabilities, vendor currency and unavailable routes.
4. Catalog workloads: representative and stratified/random categories, then large active-goal sets. Record median and maximum recomputation time, result stability, loaded data size and production bundle delta.
5. Compare exact small-case results against an exhaustive oracle before measuring larger heuristic rankings.

Never invent mission durations. When timings/costs are unknown, report overlap or probability metrics and label the evidence. A benchmark result is bounded to its model and workload.

## Milestone 3 shared allocator

- The exact small-case oracle exhausts the two legal recipe choices for a widget goal competing with a later goal for shared stock. It compares recipe identity, inventory allocation and total exact source need; all expected quantities match the engine.
- Focused contract cases cover repeated shared stock, shared intermediates, owned output short-circuit, blueprint-only ownership, direct acquisition versus explicit craft choice, optional recipes, exact blueprint links, consumed/reusable/unknown blueprint behavior, batch leftovers, inactive/priority ordering, sparse stock, pending quantities, unknown credits, locked/unavailable sources, cycles and work limits.
- Cross-feature regression pins Aklex to exactly two Lex inputs and verifies the same exact item requirement in the shared plan. Inventory reverse-use alternatives retain min/max counts rather than summing recipe alternatives. This is correctness evidence, not a global optimization claim.
- `npm run build` transforms 1,007 modules; Vite phase 22.32s; optimizer Worker 410.78 kB. The static `sharedRequirementCatalog` chunk is 2,079.48 kB / 144.65 kB gzip and includes normalized recipes and compact source identities. No pre-M3 comparison asset measurement exists, and no browser load/decode, recomputation, heap, or mobile timing has yet been captured. Measure these in M4/M5 before setting targets.
- The engine accepts a distinct pending-Foundry input and verifies it independently from owned stock. The current profile/store path has no reliable pending job source, so no runtime speed or Foundry awareness is claimed.
