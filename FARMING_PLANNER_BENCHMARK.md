# Farming Planner correctness and performance benchmark

Updated: 2026-12-14
Status: baseline measurements in progress; no performance claim made. The current-main Vite build completed in 19.05s with 999 modules; this is build timing, not planner runtime.

## Correctness oracle

The primary small-case oracle will exhaustively enumerate legal recipe/acquisition choices for synthetic goals and compare total outstanding item quantities, shared stock use and eligible source contribution. It must include alternatives, reusable blueprint ownership, consumed ingredients and batch leftovers. Larger-catalog comparisons will use exact-ID invariants and stratified generated cases.

## Baseline behavior

- Rhino Prime synthetic goal: the current graph returns the frame main blueprint plus part output/resource requirements but omits the exact three nested part blueprint identities.
- Relic Planner scores display names after expanding the generated goal index. It returns the main frame blueprint relics but not the exact nested part blueprint reward IDs.
- Current Farming view is the Requirements route. It computes flat requirements and source overlap from separate functions; it has no single recipe-choice allocation trace.
- No benchmark harness has measured planner response time, data-load time, memory or mobile behavior yet.

## Measurement plan

Establish deterministic workloads before optimization:

1. Tiny exact cases: Rhino, Rhino Prime, Trumna, Aklex, Forma, a directly farmable resource with an optional recipe, a reusable blueprint and a multi-yield recipe.
2. Shared-stock cases: two goals each needing three Orokin Cells with four owned; shared intermediates; batch leftovers; pending crafts kept separate.
3. Source cases: independent rolls, mutually exclusive rotations, conditional and unknown probabilities, vendor currency and unavailable routes.
4. Catalog workloads: representative and stratified/random categories, then large active-goal sets. Record median and maximum recomputation time, result stability, loaded data size and production bundle delta.
5. Compare exact small-case results against an exhaustive oracle before measuring larger heuristic rankings.

Never invent mission durations. When timings/costs are unknown, report overlap or probability metrics and label the evidence. A benchmark result is bounded to its model and workload.
