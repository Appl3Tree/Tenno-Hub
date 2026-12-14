# Farming Planner correctness and performance benchmark

Updated: 2026-12-14
Status: correctness baseline extended; no planner performance claim made. The rebased Vite build completed in 16.24s with 1,002 modules; this is build timing, not planner runtime.

## Correctness oracle

The primary small-case oracle will exhaustively enumerate legal recipe/acquisition choices for synthetic goals and compare total outstanding item quantities, shared stock use and eligible source contribution. It must include alternatives, reusable blueprint ownership, consumed ingredients and batch leftovers. Larger-catalog comparisons will use exact-ID invariants and stratified generated cases.

## Baseline behavior and M1 result

- At `fd9ed145`, the Rhino Prime synthetic goal returned the frame main blueprint plus part output/resource requirements but omitted the exact three nested part blueprint identities.
- Milestone 1 now passes exact-path requirement assertions for all three Rhino Prime parts. It also covers a WeaponParts blueprint through its exact non-self `resultItemType` relation, replacing the directory-prefix exception.
- The Relic Planner still scores display names after expanding the generated goal index. Exact nested part blueprint reward IDs and refinement-aware relic scoring remain M2 acceptance work.
- Current Farming view is the Requirements route. It computes flat requirements and source overlap from separate functions; it has no single recipe-choice allocation trace.
- The local AlecaFrame model now normalizes 20,260 item identities and 1,326 recipes with zero warnings. The generated data is local-only; this is ingestion correctness evidence, not planner runtime or deployed data-load performance.
- No benchmark harness has measured planner response time, data-load time, memory or mobile behavior yet.

## Measurement plan

Establish deterministic workloads before optimization:

1. Tiny exact cases: Rhino, Rhino Prime, Trumna, Aklex, Forma, a directly farmable resource with an optional recipe, a reusable blueprint and a multi-yield recipe.
2. Shared-stock cases: two goals each needing three Orokin Cells with four owned; shared intermediates; batch leftovers; pending crafts kept separate.
3. Source cases: independent rolls, mutually exclusive rotations, conditional and unknown probabilities, vendor currency and unavailable routes.
4. Catalog workloads: representative and stratified/random categories, then large active-goal sets. Record median and maximum recomputation time, result stability, loaded data size and production bundle delta.
5. Compare exact small-case results against an exhaustive oracle before measuring larger heuristic rankings.

Never invent mission durations. When timings/costs are unknown, report overlap or probability metrics and label the evidence. A benchmark result is bounded to its model and workload.
